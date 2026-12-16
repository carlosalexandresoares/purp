const $ = id => document.getElementById(id);
const nativeScreen = window.PurpNativeScreenShare || null;

import { PlayerState, TwitchPlayer, isTwitch, jumpToLiveEdge, loadTwitch, parseMediaLink, playerIsLive }
  from './media-source.js';

function formatTime(value) {
  const total = Math.max(0, Math.floor(Number(value) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
}

let youtubeReady;
function loadYouTube() {
  if (window.YT?.Player) return Promise.resolve();
  if (!youtubeReady) youtubeReady = new Promise((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { previous?.(); resolve(); };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = () => { youtubeReady = null; reject(new Error('Não foi possível carregar o YouTube.')); };
    document.head.append(script);
  });
  return youtubeReady;
}

export function initDirectMedia(socket, getConversation) {
  let conversationId = null;
  let participants = [];
  let iceServers = [];
  let watch = null;
  let player = null;
  let playerReady = false;
  let loadedId = null;
  let watchTimer = null;
  let watchTicks = 0;
  let autoplayTimer = null;
  let seekingUi = false;
  // Diferença entre o relógio do servidor e o do aparelho. Sem ela, um celular com a
  // hora errada calculava a posição do vídeo errada.
  let clockOffset = 0;
  let remoteStream = null;
  const noteServerTime = value => { if (Number.isFinite(value)) clockOffset = value - Date.now(); };
  const watchPosition = () => !watch ? 0 :
    watch.position + (watch.playing ? Math.max(0, Date.now() + clockOffset - watch.changedAt) / 1000 : 0);
  let peer = null;
  let peerId = null;
  let remoteCandidates = [];
  let screenStream = null;
  let nativeSharing = false;
  let screenStarting = false;
  let screenPeer = null;
  let nativeAudioContext = null;
  let nativeAudioTime = 0;
  const status = message => { $('dm-media-status').textContent = message || ''; };
  const emit = (name, payload = {}) => new Promise((resolve, reject) => {
    socket.timeout(8000).emit(`direct-media:${name}`, payload, (error, result) => {
      if (error) reject(new Error('A conexão demorou a responder.'));
      else if (!result?.success) reject(new Error(result?.message || 'Ação indisponível.'));
      else resolve(result);
    });
  });
  function panel(open) {
    $('dm-media').classList.toggle('hidden', !open);
    $('dm-media-toggle').setAttribute('aria-expanded', String(open));
  }
  function sendSignal(to, type, data) {
    socket.emit('direct-media:signal', { to, type, data });
  }
  function closePeer() {
    peer?.close(); peer = null; peerId = null; remoteCandidates = [];
    screenPeer?.close(); screenPeer = null;
    remoteStream = null;
    if (nativeAudioContext) void nativeAudioContext.close().catch(() => {});
    nativeAudioContext = null; nativeAudioTime = 0;
    $('dm-screen-video').srcObject = null;
  }
  // A prévia da própria tela fica sem som: tocar o áudio capturado causava eco.
  function setVideo(stream, local = false) {
    const video = $('dm-screen-video');
    if (video.srcObject !== stream) video.srcObject = stream;
    video.muted = local;
    video.classList.toggle('hidden', !stream);
    if (stream) void video.play().catch(() => {
      // Sem um toque na página o navegador só reproduz sem som; o controle do vídeo libera o som.
      video.muted = true;
      void video.play().catch(() => {});
      if (!local) status('Toque no ícone de som do vídeo para ouvir a tela.');
    });
  }
  async function tuneScreenSenders(pc) {
    for (const sender of pc.getSenders()) {
      if (!sender.track) continue;
      try {
        const parameters = sender.getParameters();
        if (!parameters.encodings?.length) continue;
        if (sender.track.kind === 'video') {
          parameters.encodings[0].maxBitrate = 4500000;
          parameters.encodings[0].maxFramerate = 30;
          parameters.degradationPreference = 'maintain-framerate';
        } else parameters.encodings[0].maxBitrate = 128000;
        await sender.setParameters(parameters).catch(() => {
          delete parameters.degradationPreference;
          return sender.setParameters(parameters);
        });
      } catch { /* O WebRTC ainda adapta a qualidade sozinho. */ }
    }
  }
  function createPeer(id) {
    if (peer && peerId === id) return peer;
    closePeer();
    peerId = id;
    peer = new RTCPeerConnection({ iceServers });
    peer.onicecandidate = event => {
      if (event.candidate) sendSignal(id, 'candidate', event.candidate.toJSON());
    };
    // Vídeo e som da tela vão para o mesmo player: ficam sincronizados e o controle
    // de volume, a tela cheia e a janela flutuante do próprio vídeo funcionam.
    peer.ontrack = event => {
      const stream = remoteStream ||= new MediaStream();
      stream.addTrack(event.track);
      event.track.addEventListener('ended', () => {
        stream.removeTrack(event.track);
        if (remoteStream === stream && !stream.getVideoTracks().length) setVideo(null);
      });
      if (stream.getVideoTracks().length) setVideo(stream);
    };
    peer.onconnectionstatechange = () => {
      if (peer?.connectionState !== 'failed') return;
      // Quem compartilha refaz o caminho de rede sem precisar recomeçar a transmissão.
      if (screenStream && typeof peer.restartIce === 'function') {
        status('Conexão de tela instável. Reconectando...');
        peer.restartIce();
        void offerScreen(id).catch(() => status('Conexão de tela instável. Tente compartilhar novamente.'));
      } else status('Conexão de tela instável. Reconectando...');
    };
    peer.oniceconnectionstatechange = () => {
      if (['connected', 'completed'].includes(peer?.iceConnectionState) &&
        $('dm-media-status').textContent.includes('Reconectando')) status('');
    };
    return peer;
  }
  async function offerScreen(id) {
    if (!screenStream || !id) return;
    const pc = createPeer(id);
    if (!pc.getSenders().some(sender => sender.track))
      for (const track of screenStream.getTracks()) pc.addTrack(track, screenStream);
    await pc.setLocalDescription(await pc.createOffer());
    sendSignal(id, 'offer', { sdp: pc.localDescription.sdp });
  }
  async function stopShare(announce = true) {
    const wasSharing = !!screenStream || nativeSharing;
    screenStream?.getTracks().forEach(track => track.stop());
    screenStream = null;
    if (nativeSharing) await nativeScreen?.stop();
    nativeSharing = false;
    if (wasSharing && announce && socket.connected) socket.emit('direct-media:share', { sharing: false });
    closePeer();
    updateShare();
  }
  function updateShare() {
    const sharer = participants.find(item => item.sharing);
    $('dm-screen-share').textContent = screenStream || nativeSharing ? 'Parar compartilhamento' : 'Compartilhar tela';
    $('dm-screen-share').disabled = !conversationId || screenStarting ||
      (!screenStream && !nativeSharing && (!!sharer || (!nativeScreen && !navigator.mediaDevices?.getDisplayMedia)));
    $('dm-screen-label').textContent = sharer ? `Tela de ${sharer.username}` : '';
    $('dm-media-participants').textContent = `${participants.length}/2 na sessão`;
    if (!sharer && !screenStream) setVideo(null);
  }
  async function startShare() {
    if (!conversationId || screenStarting || screenStream || nativeSharing) return;
    screenStarting = true; updateShare();
    let captured;
    try {
      if (nativeScreen) {
        const result = await nativeScreen.start({ iceServers, microphone: false });
        if (!conversationId || !socket.connected) throw new Error('A sessão foi encerrada.');
        await emit('share', { sharing: true });
        nativeSharing = true;
        for (const member of participants) if (member.socketId !== socket.id)
          void nativeScreen.addViewer(member.socketId);
        if (!result?.audioAvailable) status('Tela compartilhada sem áudio do dispositivo.');
      } else {
        captured = await navigator.mediaDevices.getDisplayMedia({
          video: { width: { ideal: 1920, max: 1920 }, height: { ideal: 1080, max: 1080 },
            frameRate: { ideal: 30, max: 30 } },
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false,
            suppressLocalAudioPlayback: false, restrictOwnAudio: true },
          systemAudio: 'include', selfBrowserSurface: 'exclude', surfaceSwitching: 'include' });
        const videoTrack = captured.getVideoTracks()[0];
        if (!videoTrack) throw new Error('Nenhuma imagem de tela foi recebida.');
        if ('contentHint' in videoTrack) videoTrack.contentHint = 'motion';
        const audioTrack = captured.getAudioTracks()[0];
        if (audioTrack && 'contentHint' in audioTrack) audioTrack.contentHint = 'music';
        if (!conversationId || !socket.connected) throw new Error('A sessão foi encerrada.');
        await emit('share', { sharing: true });
        screenStream = captured;
        videoTrack.addEventListener('ended', () => { void stopShare(); });
        setVideo(captured, true);
        if (!audioTrack) status('Tela compartilhada sem som. Para enviar o áudio, marque "Compartilhar áudio" ao escolher a tela.');
        const other = participants.find(item => item.socketId !== socket.id);
        if (other) await offerScreen(other.socketId);
      }
      panel(true);
      if (nativeSharing || captured?.getAudioTracks().length) status('');
    } catch (error) {
      captured?.getTracks().forEach(track => track.stop());
      if (nativeScreen && !nativeSharing) await nativeScreen.stop();
      if (screenStream || nativeSharing) await stopShare();
      status(error.name === 'NotAllowedError' ? 'Compartilhamento cancelado.' : error.message);
    } finally { screenStarting = false; updateShare(); }
  }
  function destroyPlayer() {
    clearInterval(watchTimer); watchTimer = null;
    clearTimeout(autoplayTimer);
    player?.destroy(); player = null; playerReady = false; loadedId = null;
    $('dm-watch-sound').classList.add('hidden');
  }
  function updateWatchUi() {
    $('dm-watch-toggle').textContent = watch?.playing ? 'Pausar' : 'Reproduzir';
    if (!player || !playerReady) return;
    // Em live não existe "posição": a barra some e aparece AO VIVO.
    const live = playerIsLive(player);
    $('dm-watch-position').classList.toggle('hidden', live);
    $('dm-watch-time').classList.toggle('live', live);
    if (live) {
      $('dm-watch-time').textContent = player.offline ? 'Canal offline' : '● AO VIVO';
      $('dm-watch-sound').classList.toggle('hidden', !player.isMuted?.());
      return;
    }
    const duration = player.getDuration?.() || 0;
    const current = player.getCurrentTime?.() || 0;
    const range = $('dm-watch-position');
    if (duration) range.max = String(Math.floor(duration));
    if (!seekingUi) range.value = String(Math.floor(current));
    $('dm-watch-time').textContent = `${formatTime(seekingUi ? range.value : current)} / ${formatTime(duration)}`;
    $('dm-watch-sound').classList.toggle('hidden', !player.isMuted?.());
  }
  // Se o navegador bloquear o vídeo com som, ele toca sem som e aparece "Ativar som".
  function checkAutoplay() {
    clearTimeout(autoplayTimer);
    autoplayTimer = setTimeout(() => {
      if (!player || !playerReady || !watch?.playing) return;
      const playerState = player.getPlayerState();
      if (playerState === PlayerState.PLAYING || playerState === PlayerState.BUFFERING || player.isMuted()) return;
      player.mute(); player.playVideo();
      status('O navegador bloqueou o som automático. Toque em "Ativar som".');
      updateWatchUi();
    }, 1500);
  }
  // Mantém as duas pessoas no mesmo ponto do vídeo, corrigindo atrasos de carregamento.
  function syncWatch(force = false) {
    if (!player || !playerReady || !watch || loadedId !== watch.videoId) return;
    const expected = watchPosition();
    const duration = player.getDuration?.() || 0;
    const playerState = player.getPlayerState();
    const buffering = playerState === PlayerState.BUFFERING;
    const playing = playerState === PlayerState.PLAYING || buffering;
    if (playerIsLive(player)) {
      // Live: cada um no ponto ao vivo; só play e pausa são combinados.
      if (watch.playing && !playing) { jumpToLiveEdge(player); player.playVideo(); checkAutoplay(); }
      else if (!watch.playing && playing) player.pauseVideo();
      return;
    }
    if (duration && expected >= duration - 1) {
      if (!watch.playing && playing) player.pauseVideo();
      return;
    }
    const difference = Math.abs((player.getCurrentTime?.() || 0) - expected);
    const tolerance = force ? 0.75 : buffering ? 6 : 1;
    // Em vídeo apenas carregado (sem tocar), seekTo faria o vídeo começar sozinho.
    if (difference > tolerance && (watch.playing || playerState !== PlayerState.CUED))
      player.seekTo(expected, true);
    if (watch.playing && !playing) { player.playVideo(); checkAutoplay(); }
    else if (!watch.playing && playing) player.pauseVideo();
  }
  async function applyWatch(next) {
    watch = next;
    $('dm-watch-controls').classList.toggle('hidden', !watch);
    $('dm-watch-player').classList.toggle('hidden', !watch);
    if (!watch) { destroyPlayer(); return; }
    panel(true);
    updateWatchUi();
    try {
      const twitch = isTwitch(watch.videoId);
      // Trocar entre YouTube e Twitch exige outro player.
      if (player && (player instanceof TwitchPlayer) !== twitch) destroyPlayer();
      await (twitch ? loadTwitch() : loadYouTube());
      if (!watch || watch !== next || !conversationId) return;
      if (!player) {
        $('dm-watch-player').replaceChildren();
        const mount = document.createElement('div');
        mount.className = 'dm-watch-mount';
        $('dm-watch-player').append(mount);
        loadedId = watch.videoId;
        const events = {
          onReady: () => { playerReady = true; syncWatch(true); updateWatchUi(); },
          onStateChange: () => updateWatchUi(),
          onOffline: () => updateWatchUi(),
        };
        player = twitch
          ? new TwitchPlayer(mount, { key: watch.videoId, autoplay: watch.playing, muted: false,
            startSeconds: watchPosition(), events })
          : new YT.Player(mount, { videoId: watch.videoId,
            playerVars: { playsinline: 1, controls: 0, rel: 0, disablekb: 1, start: Math.floor(watchPosition()) },
            events });
        watchTicks = 0;
        clearInterval(watchTimer);
        watchTimer = setInterval(() => {
          updateWatchUi();
          if (++watchTicks % 3 === 0) syncWatch();
        }, 1000);
      } else if (loadedId !== watch.videoId) {
        loadedId = watch.videoId;
        const options = { videoId: watch.videoId, startSeconds: watchPosition() };
        if (watch.playing) { player.loadVideoById(options); checkAutoplay(); }
        else player.cueVideoById(options);
      } else syncWatch(true);
      updateWatchUi();
    } catch (error) { status(error.message); }
  }
  async function receiveNative({ from, type, data }) {
    if (nativeSharing) {
      if (['screen-answer', 'screen-candidate'].includes(type))
        await nativeScreen.signal(from, type, data).catch(() => {});
      return;
    }
    if (type === 'screen-offer') {
      screenPeer?.close();
      screenPeer = new RTCPeerConnection({ iceServers });
      screenPeer.onicecandidate = event => {
        if (event.candidate) sendSignal(from, 'screen-candidate', event.candidate.toJSON());
      };
      screenPeer.ontrack = event => setVideo(new MediaStream([event.track]));
      screenPeer.ondatachannel = event => {
        if (event.channel.label !== 'screen-audio') { event.channel.close(); return; }
        event.channel.binaryType = 'arraybuffer';
        event.channel.onmessage = message => {
          if (!(message.data instanceof ArrayBuffer) || message.data.byteLength !== 1920) return;
          try {
            const context = nativeAudioContext ||= new AudioContext();
            const buffer = context.createBuffer(1, 960, 48000);
            const samples = new DataView(message.data);
            const output = buffer.getChannelData(0);
            for (let i = 0; i < 960; i++) output[i] = samples.getInt16(i * 2, true) / 32768;
            const source = context.createBufferSource(); source.buffer = buffer;
            source.connect(context.destination);
            nativeAudioTime = Math.max(context.currentTime + 0.06,
              Math.min(nativeAudioTime || 0, context.currentTime + 0.2));
            source.start(nativeAudioTime); nativeAudioTime += buffer.duration;
            if (context.state === 'suspended') void context.resume().catch(() => {});
          } catch { /* O vídeo continua se o áudio não estiver disponível. */ }
        };
      };
      await screenPeer.setRemoteDescription({ type: 'offer', sdp: data.sdp });
      await screenPeer.setLocalDescription(await screenPeer.createAnswer());
      sendSignal(from, 'screen-answer', { sdp: screenPeer.localDescription.sdp });
    } else if (type === 'screen-candidate' && screenPeer) {
      await screenPeer.addIceCandidate(data).catch(() => {});
    }
  }
  async function leave() {
    await stopShare();
    if (conversationId && socket.connected) socket.emit('direct-media:leave', {});
    conversationId = null; participants = []; watch = null;
    closePeer(); destroyPlayer();
    panel(false); updateShare();
  }
  async function open(conversation) {
    await leave();
    if (!conversation || conversation.status !== 'ACTIVE' || conversation.incomingRequest || conversation.outgoingRequest) {
      $('dm-media-toggle').classList.add('hidden'); return;
    }
    $('dm-media-toggle').classList.remove('hidden');
    try {
      const result = await emit('join', { conversationId: conversation.id });
      conversationId = conversation.id;
      participants = result.participants; iceServers = result.iceServers || [];
      noteServerTime(result.serverNow);
      updateShare();
      await applyWatch(result.watch);
      if (participants.some(item => item.sharing)) panel(true);
    } catch (error) { status(error.message); }
  }
  socket.on('direct-media:state', payload => {
    if (payload.conversationId !== conversationId) return;
    noteServerTime(payload.serverNow);
    const previous = participants.find(item => item.sharing);
    participants = payload.participants;
    const other = participants.find(item => item.socketId !== socket.id);
    if (!other || previous && previous.socketId !== other.socketId && !screenStream && !nativeSharing) closePeer();
    if (screenStream && other && peerId !== other.socketId) void offerScreen(other.socketId).catch(error => status(error.message));
    if (nativeSharing && other) void nativeScreen.addViewer(other.socketId);
    if (!payload.participants.some(item => item.sharing)) closePeer();
    updateShare();
    if (payload.watch?.changedAt !== watch?.changedAt || payload.watch?.videoId !== watch?.videoId)
      void applyWatch(payload.watch);
    if (payload.participants.some(item => item.sharing)) panel(true);
  });
  socket.on('direct-media:peer-left', payload => {
    if (payload.conversationId !== conversationId) return;
    if (peerId === payload.socketId) closePeer();
    if (nativeSharing) void nativeScreen.removeViewer(payload.socketId);
  });
  socket.on('direct-media:closed', payload => {
    if (payload.conversationId === conversationId) {
      void leave(); status('Sessão encerrada.');
    }
  });
  socket.on('direct-media:signal', async payload => {
    if (payload.conversationId !== conversationId) return;
    try {
      if (payload.type.startsWith('screen-')) return await receiveNative(payload);
      const pc = createPeer(payload.from);
      if (payload.type === 'offer') {
        await pc.setRemoteDescription({ type: 'offer', sdp: payload.data.sdp });
        for (const candidate of remoteCandidates.splice(0)) await pc.addIceCandidate(candidate).catch(() => {});
        await pc.setLocalDescription(await pc.createAnswer());
        sendSignal(payload.from, 'answer', { sdp: pc.localDescription.sdp });
      } else if (payload.type === 'answer') {
        await pc.setRemoteDescription({ type: 'answer', sdp: payload.data.sdp });
        for (const candidate of remoteCandidates.splice(0)) await pc.addIceCandidate(candidate).catch(() => {});
        void tuneScreenSenders(pc);
      } else if (pc.remoteDescription) await pc.addIceCandidate(payload.data).catch(() => {});
      else if (remoteCandidates.length < 30) remoteCandidates.push(payload.data);
    } catch (error) { status(`Falha na conexão de tela: ${error.message}`); }
  });
  socket.on('disconnect', () => { void stopShare(false); closePeer(); participants = []; updateShare(); });
  socket.on('connect', () => { if (getConversation()?.id === conversationId) void open(getConversation()); });
  nativeScreen?.onSignal(({ to, type, data }) => {
    if (nativeSharing) sendSignal(to, type, data);
  });
  nativeScreen?.onStopped(() => { if (nativeSharing) void stopShare(); });
  $('dm-media-toggle').addEventListener('click', () => panel($('dm-media').classList.contains('hidden')));
  $('dm-media-close').addEventListener('click', () => panel(false));
  $('dm-watch-form').addEventListener('submit', async event => {
    event.preventDefault();
    const videoId = parseMediaLink($('dm-watch-url').value);
    if (!videoId) return status('Cole um link do YouTube (vídeo ou live) ou da Twitch (canal ou vídeo).');
    try { await emit('watch', { action: 'load', videoId }); status(isTwitch(videoId) ? 'Twitch aberta para as duas pessoas. Canais +18 só abrem para quem estiver logado na Twitch.' : 'Vídeo aberto para as duas pessoas.'); }
    catch (error) { status(error.message); }
  });
  async function sendWatch(action, position) {
    try {
      const result = await emit('watch', { action, position });
      noteServerTime(result.serverNow);
      status('');
    } catch (error) { status(error.message); }
  }
  $('dm-watch-toggle').addEventListener('click', () => {
    if (!watch) return;

    void sendWatch(watch.playing ? 'pause' : 'play');
  });
  $('dm-watch-stop').addEventListener('click', () => { void sendWatch('stop'); });
  $('dm-watch-position').addEventListener('input', () => { seekingUi = true; updateWatchUi(); });
  $('dm-watch-position').addEventListener('change', event => {
    seekingUi = false;
    void sendWatch('seek', Number(event.target.value));
  });
  $('dm-watch-sound').addEventListener('click', () => {
    if (!player || !playerReady) return;
    player.unMute();
    if (watch?.playing) player.playVideo();
    status(''); updateWatchUi();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') syncWatch(true);
  });
  $('dm-screen-share').addEventListener('click', () => {
    if (screenStream || nativeSharing) void stopShare(); else void startShare();
  });
  window.addEventListener('beforeunload', () => { void stopShare(); if (conversationId) socket.emit('direct-media:leave', {}); });
  updateShare();
  return { open, leave };
}
