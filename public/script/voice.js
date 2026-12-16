import state from './state.js';

const $ = id => document.getElementById(id);
const peers = new Map();
const pendingCandidates = new Map();
const pendingScreenSignals = new Map();
let stream = null;
let screenStream = null;
// Um único MediaStream identifica as faixas de tela (vídeo + áudio) para os outros
// participantes. Assim o áudio da tela nunca é confundido com o microfone.
let screenSendStream = null;
let screenMode = localStorage.getItem('purpScreenMode') === 'detail' ? 'detail' : 'motion';
let screenVolume = Math.min(100, Math.max(0, Number(localStorage.getItem('purpScreenVolume') ?? 100) || 0));
let viewerTheater = false;
let rejoin = null;
let nativeSharing = false;
let nativeStarting = false;
const nativeScreen = window.PurpNativeScreenShare || null;
let sharingInProgress = false;
let viewerDismissed = false;
let viewerMinimized = false;
let lastSharerId = null;
let active = null;
let participants = [];
let muted = false;
let forcedMuted = false;
let canModerate = false;
let audioContext = null;
let speakingTimer = null;
let speaking = false;
let speakingSentAt = 0;
let lastLoudAt = 0;
let creating = false;
const audioContainer = document.createElement('div');
audioContainer.hidden = true;
$('voice-dock-body').append(audioContainer);
const status = text => { $('voice-section-status').textContent = text || ''; };
const dockStatus = text => { $('voice-dock-status').textContent = text || ''; };
const element = (tag, text, className = '') => {
  const node = document.createElement(tag); node.textContent = text; node.className = className; return node;
};
function emit(event, payload = {}) {
  return new Promise((resolve, reject) => {
    state.socket.timeout(8000).emit(event, payload, (error, result) => {
      if (error) reject(new Error('A conexão demorou a responder. Tente novamente.'));
      else if (!result?.success) reject(new Error(result?.message || 'Não foi possível concluir a ação.'));
      else resolve(result);
    });
  });
}
function syncProjectionOption() {
  const linked = !!state.liveActive && !!state.currentLiveId;
  $('voice-link-wrap').classList.toggle('hidden', !linked);
  if (!linked) $('voice-link-projection').checked = false;
  $('voice-video-volume-wrap').classList.toggle('hidden',
    !(active?.room.linkedLiveId && active.room.linkedLiveId === state.currentLiveId));
}
async function loadRooms() {
  if (!state.roomId || !state.socket.connected) return;
  try {
    const result = await emit('voice:list', { roomId: state.roomId });
    const list = $('voice-room-list'); list.replaceChildren();
    $('voice-room-count').textContent = result.rooms.length ? `${result.rooms.length} aberta(s)` : '';
    // Sem chamada aberta, a barra de voz some da tela e fica só o ícone no cabeçalho.
    $('voice-section').classList.toggle('has-rooms', result.rooms.length > 0);
    if (!result.rooms.length) list.append(element('p', 'Nenhuma sala de voz aberta.'));
    for (const room of result.rooms) {
      const card = element('div', '', 'voice-room-card');
      const copy = element('div', '');
      copy.append(element('strong', room.name),
        element('small', `${room.participantCount}/${room.maxParticipants} na chamada${room.projectionActive ? ' · Projeção' : ''}`));
      const actions = element('div', '', 'voice-room-actions');
      const join = element('button', active?.room.id === room.id ? 'Na chamada' : 'Entrar');
      join.type = 'button'; join.disabled = !!active || room.participantCount >= room.maxParticipants;
      join.addEventListener('click', () => joinVoice(room.id));
      actions.append(join);
      const watch = element('button', 'Só assistir');
      watch.type = 'button'; watch.disabled = !!active || room.participantCount >= room.maxParticipants;
      watch.addEventListener('click', () => joinVoice(room.id, true));
      actions.append(watch);
      if (canModerate) {
        const close = element('button', 'Encerrar'); close.type = 'button';
        close.addEventListener('click', async () => {
          if (!confirm('Encerrar esta sala de voz para todos?')) return;
          close.disabled = true;
          try { await emit('voice:close', { voiceRoomId: room.id }); await loadRooms(); }
          catch (error) { status(error.message); close.disabled = false; }
        });
        actions.append(close);
      }
      card.append(copy, actions); list.append(card);
    }
    status('');
  } catch (error) { status(error.message); }
}
function stopMedia() {
  if (speakingTimer) clearInterval(speakingTimer);
  speakingTimer = null; speaking = false;
  audioContext?.close().catch(() => {});
  audioContext = null;
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
}
function stopNativeScreenAudio(peer) {
  peer.nativeAudioChannel?.close();
  peer.nativeAudioChannel = null;
  void peer.nativeAudioContext?.close().catch(() => {});
  peer.nativeAudioContext = null;
  peer.nativeGain = null;
  peer.nativeAudioTime = 0;
}
function playNativeScreenAudio(peer, data) {
  if (!(data instanceof ArrayBuffer) || data.byteLength !== 1920 || !window.AudioContext) return;
  try {
    const context = peer.nativeAudioContext ||= new AudioContext();
    if (!peer.nativeGain) {
      peer.nativeGain = context.createGain();
      peer.nativeGain.connect(context.destination);
    }
    peer.nativeGain.gain.value = screenVolume / 100;
    const samples = new DataView(data);
    const buffer = context.createBuffer(1, data.byteLength / 2, 48000);
    const output = buffer.getChannelData(0);
    for (let i = 0; i < output.length; i++) output[i] = samples.getInt16(i * 2, true) / 32768;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(peer.nativeGain);
    peer.nativeAudioTime = Math.max(context.currentTime + 0.06,
      Math.min(peer.nativeAudioTime || 0, context.currentTime + 0.2));
    source.start(peer.nativeAudioTime);
    peer.nativeAudioTime += buffer.duration;
    if (context.state === 'suspended') void context.resume().catch(() => {});
  } catch { /* O vídeo continua disponível se o áudio não puder iniciar. */ }
}
function closePeer(id) {
  const peer = peers.get(id);
  if (!peer) return;
  clearTimeout(peer.restartTimer);
  peer.pc.close();
  peer.screenPc?.close();
  stopNativeScreenAudio(peer);
  if (nativeSharing) void nativeScreen?.removeViewer(id);
  peer.audio.remove();
  peer.screenAudio.remove();
  peer.screenStream?.getTracks().forEach(track => track.stop());
  peers.delete(id);
  pendingCandidates.delete(id);
  tuneScreenSenders();
}
function endVoice(send = true, message = '') {
  if (send && active && state.socket.connected)
    state.socket.emit('voice:leave', {});
  stopScreenShare(false);
  for (const id of [...peers.keys()]) closePeer(id);
  pendingScreenSignals.clear();
  stopMedia();
  active = null; participants = []; muted = false; forcedMuted = false;
  viewerDismissed = false; viewerMinimized = false; lastSharerId = null;
  screenSendStream = null; setTheater(false);
  updateScreenView();
  $('voice-dock').classList.add('hidden');
  document.body.classList.remove('voice-active');
  dockStatus('');
  if (message) status(message);
  void loadRooms();
}
function sendSignal(to, type, data) {
  if (active) state.socket.emit('voice:signal', { to, type, data });
}
function createPeer(id) {
  if (peers.has(id)) return peers.get(id);
  if (!active || !stream) return null;
  const pc = new RTCPeerConnection({ iceServers: active.iceServers });
  const audio = document.createElement('audio');
  audio.autoplay = true; audio.playsInline = true;
  audio.setAttribute('aria-label', 'Áudio da chamada');
  const screenAudio = document.createElement('audio');
  screenAudio.autoplay = true; screenAudio.playsInline = true;
  screenAudio.setAttribute('aria-label', 'Áudio da tela compartilhada');
  audioContainer.append(audio, screenAudio);
  screenAudio.volume = screenVolume / 100;
  const peer = { pc, audio, volume: 100, locallyMuted: false, screenStream: null,
    screenAudio, screenSender: null, screenAudioSender: null, videoTask: Promise.resolve(), makingOffer: false,
    ignoreOffer: false, settingRemoteAnswer: false, needsNegotiation: false,
    incoming: Promise.resolve(), restartTimer: null, reconnecting: false };
  peers.set(id, peer);
  if (!stream.getAudioTracks().length) pc.addTransceiver('audio', { direction: 'recvonly' });
  for (const track of stream.getTracks()) pc.addTrack(track, stream);
  pc.addTransceiver('video', { direction: 'recvonly' });
  if (screenStream) {
    peer.screenSender = pc.addTrack(screenStream.getVideoTracks()[0], screenTracksStream());
    const screenAudioTrack = screenStream.getAudioTracks()[0];
    if (screenAudioTrack) peer.screenAudioSender = pc.addTrack(screenAudioTrack, screenTracksStream());
  }
  pc.onnegotiationneeded = () => { void offerTo(id); };
  pc.onicecandidate = event => {
    if (event.candidate) sendSignal(id, 'candidate', event.candidate.toJSON());
  };
  pc.ontrack = event => {
    if (event.track.kind === 'video') {
      peer.screenStream = new MediaStream([event.track]);
      const clearVideo = () => {
        if (peer.screenStream?.getVideoTracks()[0] === event.track) peer.screenStream = null;
        updateScreenView();
      };
      event.track.addEventListener('ended', clearVideo);
      event.track.addEventListener('mute', updateScreenWaiting);
      event.track.addEventListener('unmute', updateScreenWaiting);
      updateScreenView();
      return;
    }
    if (event.streams.some(remoteStream => remoteStream.getVideoTracks().length)) {
      screenAudio.srcObject = new MediaStream([event.track]);
      screenAudio.volume = screenVolume / 100;
      screenAudio.muted = !participants.some(person => person.socketId === id && person.sharing);
      if (event.track.readyState === 'live')
        screenAudio.play().catch(() => dockStatus('Toque em Expandir para ativar o áudio da tela.'));
      return;
    }
    audio.srcObject = event.streams[0] || new MediaStream([event.track]);
    audio.muted = peer.locallyMuted || !!participants.find(item => item.socketId === id)?.forcedMuted;
    audio.play().catch(() => dockStatus('Toque em Expandir para ativar o áudio desta chamada.'));
  };
  pc.onconnectionstatechange = () => {
    clearTimeout(peer.restartTimer);
    if (pc.connectionState === 'failed') restartPeer(id, peer);
    // "disconnected" costuma se resolver sozinho; se durar, a conexão é refeita.
    else if (pc.connectionState === 'disconnected')
      peer.restartTimer = setTimeout(() => restartPeer(id, peer), 4000);
    else if (pc.connectionState === 'connected' && peer.reconnecting) {
      peer.reconnecting = false;
      dockStatus('');
    }
  };
  tuneScreenSenders();
  return peer;
}
// Refaz o caminho de rede (ICE restart) sem derrubar a chamada.
function restartPeer(id, peer) {
  if (peers.get(id) !== peer || !active || ['closed', 'connected'].includes(peer.pc.connectionState)) return;
  peer.reconnecting = true;
  dockStatus('Conexão instável. Reconectando...');
  if (typeof peer.pc.restartIce === 'function') peer.pc.restartIce();
  else void offerTo(id);
}
function screenTracksStream() {
  return screenSendStream ||= new MediaStream();
}
// Divide a banda de envio entre os espectadores: na chamada cada pessoa recebe uma
// cópia da tela, então 5 Mbps para cada uma sobrecarregava a internet de quem compartilha.
function screenBitrate() {
  const viewers = Math.max(1, peers.size);
  return Math.round(Math.min(4500000, Math.max(1200000, 9000000 / viewers)));
}
async function tuneSender(sender, video) {
  if (!sender?.track) return;
  let parameters;
  try { parameters = sender.getParameters(); } catch { return; }
  // Antes da negociação não há codificação para ajustar; o ajuste é refeito depois dela.
  if (!parameters.encodings?.length) return;
  const encoding = parameters.encodings[0];
  if (video) {
    encoding.maxBitrate = screenBitrate();
    encoding.maxFramerate = screenMode === 'detail' ? 15 : 30;
    parameters.degradationPreference = screenMode === 'detail' ? 'maintain-resolution' : 'maintain-framerate';
  } else encoding.maxBitrate = 128000;
  try { await sender.setParameters(parameters); }
  catch {
    delete parameters.degradationPreference;
    try { await sender.setParameters(parameters); } catch { /* O WebRTC ainda adapta a qualidade sozinho. */ }
  }
}
function tuneScreenSenders() {
  if (!screenStream) return;
  for (const peer of peers.values()) {
    void tuneSender(peer.screenSender, true);
    void tuneSender(peer.screenAudioSender, false);
  }
}
function applyScreenHints(captured) {
  const video = captured?.getVideoTracks()[0];
  if (video && 'contentHint' in video) video.contentHint = screenMode === 'detail' ? 'detail' : 'motion';
  const audio = captured?.getAudioTracks()[0];
  if (audio && 'contentHint' in audio) audio.contentHint = 'music';
  void video?.applyConstraints({ frameRate: { ideal: screenMode === 'detail' ? 15 : 30, max: 30 } }).catch(() => {});
}
function screenCaptureOptions() {
  return { video: { width: { ideal: 1920, max: 1920 }, height: { ideal: 1080, max: 1080 },
    frameRate: { ideal: screenMode === 'detail' ? 15 : 30, max: 30 } },
  // Som de vídeos e jogos não deve passar pelos filtros feitos para voz.
  audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false,
    suppressLocalAudioPlayback: false, restrictOwnAudio: true },
  systemAudio: 'include', selfBrowserSurface: 'exclude', surfaceSwitching: 'include' };
}
function setTheater(on) {
  viewerTheater = !!on;
  $('voice-screen-view').classList.toggle('theater', viewerTheater);
  document.body.classList.toggle('voice-theater', viewerTheater);
  $('voice-screen-theater').textContent = viewerTheater ? 'Reduzir' : 'Ampliar';
  $('voice-screen-theater').setAttribute('aria-pressed', String(viewerTheater));
}
function expandDock() {
  $('voice-dock-body').classList.remove('hidden');
  $('voice-dock-expand').textContent = 'Recolher';
  $('voice-dock-expand').setAttribute('aria-expanded', 'true');
}
function updateScreenWaiting() {
  const track = $('voice-screen-video').srcObject?.getVideoTracks()[0];
  const sharer = participants.find(person => person.sharing);
  const self = sharer?.socketId === state.socket.id;
  $('voice-screen-waiting').textContent = nativeSharing && self
    ? 'Sua tela está sendo transmitida pelo Android.'
    : track?.muted ? 'Imagem parada ou carregando...' : 'Aguardando vídeo...';
  $('voice-screen-waiting').classList.toggle('hidden', !sharer || (!!track && !track.muted));
}
function updateScreenView() {
  const sharer = participants.find(person => person.sharing);
  if (sharer?.socketId !== lastSharerId) {
    lastSharerId = sharer?.socketId || null;
    viewerDismissed = false;
    viewerMinimized = false;
  }
  const self = !!sharer && sharer.socketId === state.socket.id;
  const peer = sharer && peers.get(sharer.socketId);
  const visibleStream = self ? screenStream : peer?.screenStream;
  const view = $('voice-screen-view');
  const video = $('voice-screen-video');
  if (!sharer || viewerDismissed || viewerMinimized) setTheater(false);
  view.classList.toggle('hidden', !sharer || viewerDismissed);
  view.classList.toggle('minimized', viewerMinimized);
  $('voice-screen-watch').classList.toggle('hidden', !sharer || !viewerDismissed);
  $('voice-screen-minimize').textContent = viewerMinimized ? 'Expandir vídeo' : 'Minimizar';
  $('voice-screen-label').textContent = sharer ? (self ? 'Sua tela' : `Tela de ${sharer.username}`) : '';
  // Uma faixa "muda" (tela parada) mantém o último quadro em vez de piscar preto.
  const playingStream = visibleStream?.getVideoTracks().some(track => track.readyState === 'live')
    ? visibleStream : null;
  if (video.srcObject !== playingStream) {
    if (!playingStream && document.pictureInPictureElement === video)
      void document.exitPictureInPicture().catch(() => {});
    video.srcObject = playingStream;
  }
  for (const [id, current] of peers) current.screenAudio.muted = id !== sharer?.socketId;
  if (playingStream && video.paused) void video.play().catch(() => {});
  updateScreenWaiting();
  $('voice-screen-pip').classList.toggle('hidden', !document.pictureInPictureEnabled || !playingStream);
  $('voice-screen-volume-wrap').classList.toggle('hidden', !sharer || self);
  const button = $('voice-screen-share');
  button.textContent = screenStream || nativeSharing ? 'Parar compartilhamento' : 'Compartilhar tela';
  button.disabled = !active || sharingInProgress || nativeStarting || (!screenStream && !nativeSharing &&
    ((!nativeScreen && !navigator.mediaDevices?.getDisplayMedia) ||
      !!(sharer && sharer.socketId !== state.socket.id)));
  if (!screenStream && !nativeSharing && !nativeScreen && !navigator.mediaDevices?.getDisplayMedia)
    button.title = 'Compartilhamento de tela indisponível neste dispositivo.';
  else if (!screenStream && sharer && sharer.socketId !== state.socket.id)
    button.title = 'Aguarde o compartilhamento atual terminar.';
  else button.removeAttribute('title');
  $('voice-screen-mode-wrap').classList.toggle('hidden', !active || !!nativeScreen ||
    !navigator.mediaDevices?.getDisplayMedia || !!(sharer && !self));
}
function stopScreenShare(announce = true) {
  if (nativeSharing || nativeStarting) {
    nativeSharing = false; nativeStarting = false;
    void nativeScreen?.stop();
    if (announce && active && state.socket.connected)
      state.socket.emit('voice:share', { sharing: false });
    updateScreenView();
    return;
  }
  if (!screenStream) return;
  const oldStream = screenStream;
  screenStream = null;
  oldStream.getTracks().forEach(track => track.stop());
  if (announce && active && state.socket.connected)
    state.socket.emit('voice:share', { sharing: false });
  for (const peer of peers.values()) {
    if (peer.screenSender) {
      peer.videoTask = peer.videoTask.then(() => peer.screenSender.replaceTrack(null)).catch(() => {});
    }
    if (peer.screenAudioSender)
      void peer.screenAudioSender.replaceTrack(null).catch(() => {});
  }
  updateScreenView();
}
async function startScreenShare() {
  if (!active || screenStream || nativeSharing || sharingInProgress) return;
  sharingInProgress = true;
  updateScreenView();
  let captured;
  try {
    if (nativeScreen) {
      nativeStarting = true;
      const nativeResult = await nativeScreen.start({ iceServers: active.iceServers,
        microphone: !!stream?.getAudioTracks().length });
      if (!active || !state.socket.connected) throw new Error('A chamada foi encerrada.');
      await emit('voice:share', { sharing: true });
      nativeSharing = true; nativeStarting = false;
      for (const person of participants) if (person.socketId !== state.socket.id)
        void nativeScreen.addViewer(person.socketId);
      expandDock();
      if (!nativeResult?.audioAvailable) dockStatus('Sua tela está sem áudio: o Android exige versão 10 ou mais recente e permissão de microfone.');
      else dockStatus('');
      return;
    }
    captured = await navigator.mediaDevices.getDisplayMedia(screenCaptureOptions());
    const track = captured.getVideoTracks()[0];
    if (!track) throw new Error('Nenhuma imagem de tela foi recebida.');
    applyScreenHints(captured);
    if (!active || !state.socket.connected) throw new Error('A chamada foi encerrada.');
    await emit('voice:share', { sharing: true });
    if (!active || !state.socket.connected) throw new Error('A chamada foi encerrada.');
    screenStream = captured;
    track.addEventListener('ended', () => stopScreenShare());
    const screenAudioTrack = captured.getAudioTracks()[0];
    // Todos os participantes recebem a tela ao mesmo tempo, em vez de um por vez.
    await Promise.all([...peers.values()].map(async peer => {
      if (peer.screenSender) {
        peer.videoTask = peer.videoTask.then(() => peer.screenSender.replaceTrack(track));
        await peer.videoTask;
      } else peer.screenSender = peer.pc.addTrack(track, screenTracksStream());
      if (screenAudioTrack) {
        if (peer.screenAudioSender) await peer.screenAudioSender.replaceTrack(screenAudioTrack);
        else peer.screenAudioSender = peer.pc.addTrack(screenAudioTrack, screenTracksStream());
      }
    }));
    tuneScreenSenders();
    expandDock();
    dockStatus(screenAudioTrack ? '' :
      'Tela compartilhada sem som. Para enviar o áudio, marque "Compartilhar áudio" ao escolher a tela.');
    updateScreenView();
  } catch (error) {
    if (screenStream || nativeStarting || nativeSharing) stopScreenShare();
    else captured?.getTracks().forEach(track => track.stop());
    dockStatus(error.name === 'NotAllowedError' ? 'Compartilhamento de tela cancelado.' :
      error.message || 'Não foi possível compartilhar a tela.');
  } finally { sharingInProgress = false; updateScreenView(); }
}
async function receiveNativeScreenSignal({ from, type, data }) {
  if (typeof from !== 'string' || !active) return;
  if (!participants.some(person => person.socketId === from)) {
    if (!pendingScreenSignals.has(from)) pendingScreenSignals.set(from, []);
    if (pendingScreenSignals.get(from).length < 30)
      pendingScreenSignals.get(from).push({ from, type, data });
    return;
  }
  if (nativeSharing) {
    if (['screen-answer', 'screen-candidate'].includes(type))
      await nativeScreen.signal(from, type, data).catch(() => {});
    return;
  }
  if (type !== 'screen-offer' && type !== 'screen-candidate') return;
  const peer = createPeer(from);
  if (!peer) return;
  if (!peer.screenPc) {
    peer.screenPc = new RTCPeerConnection({ iceServers: active.iceServers });
    peer.screenCandidates = [];
    peer.screenPc.addTransceiver('video', { direction: 'recvonly' });
    peer.screenPc.ontrack = event => {
      peer.screenStream = new MediaStream([event.track]);
      event.track.addEventListener('ended', () => {
        if (peer.screenStream?.getVideoTracks()[0] === event.track) peer.screenStream = null;
        updateScreenView();
      });
      event.track.addEventListener('unmute', updateScreenView);
      updateScreenView();
    };
    peer.screenPc.onicecandidate = event => {
      if (event.candidate) sendSignal(from, 'screen-candidate', event.candidate.toJSON());
    };
    peer.screenPc.ondatachannel = event => {
      if (event.channel.label !== 'screen-audio') { event.channel.close(); return; }
      stopNativeScreenAudio(peer);
      peer.nativeAudioChannel = event.channel;
      event.channel.binaryType = 'arraybuffer';
      event.channel.onmessage = message => {
        if (participants.some(person => person.socketId === from && person.sharing))
          playNativeScreenAudio(peer, message.data);
      };
      event.channel.onclose = () => {
        if (peer.nativeAudioChannel === event.channel) stopNativeScreenAudio(peer);
      };
    };
  }
  if (type === 'screen-candidate') {
    if (peer.screenPc.remoteDescription) await peer.screenPc.addIceCandidate(data).catch(() => {});
    else if (peer.screenCandidates.length < 30) peer.screenCandidates.push(data);
    return;
  }
  if (peer.screenPc.signalingState !== 'stable') {
    peer.screenPc.close(); peer.screenPc = null;
    return receiveNativeScreenSignal({ from, type, data });
  }
  await peer.screenPc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
  for (const candidate of peer.screenCandidates.splice(0))
    await peer.screenPc.addIceCandidate(candidate).catch(() => {});
  await peer.screenPc.setLocalDescription(await peer.screenPc.createAnswer());
  sendSignal(from, 'screen-answer', { sdp: peer.screenPc.localDescription.sdp });
}
function flushScreenSignals() {
  for (const [id, queued] of pendingScreenSignals) {
    if (!participants.some(person => person.socketId === id)) continue;
    pendingScreenSignals.delete(id);
    for (const signal of queued) void receiveNativeScreenSignal(signal)
      .catch(() => dockStatus('Falha ao receber a tela do Android.'));
  }
}
async function offerTo(id) {
  const peer = createPeer(id);
  if (!peer) return;
  if (peer.makingOffer || peer.pc.signalingState !== 'stable') {
    peer.needsNegotiation = true;
    return;
  }
  peer.makingOffer = true;
  peer.needsNegotiation = false;
  try {
    await peer.pc.setLocalDescription(await peer.pc.createOffer());
    if (peers.get(id) === peer && active && peer.pc.signalingState === 'have-local-offer')
      sendSignal(id, 'offer', { sdp: peer.pc.localDescription.sdp });
  } catch {
    if (peer.pc.signalingState !== 'closed') dockStatus('Não foi possível atualizar a transmissão.');
  } finally {
    peer.makingOffer = false;
  }
}
async function flushCandidates(id) {
  const peer = peers.get(id);
  if (!peer?.pc.remoteDescription) return;
  for (const candidate of pendingCandidates.get(id) || [])
    await peer.pc.addIceCandidate(candidate).catch(() => {});
  pendingCandidates.delete(id);
}
async function receiveSignal({ from, type, data } = {}) {
  if (!active || typeof from !== 'string' || !['offer', 'answer', 'candidate'].includes(type)) return;
  if (type === 'candidate' && !peers.has(from)) {
    if (!pendingCandidates.has(from)) pendingCandidates.set(from, []);
    if (pendingCandidates.get(from).length < 30) pendingCandidates.get(from).push(data);
    return;
  }
  const peer = createPeer(from);
  if (!peer) return;
  peer.incoming = peer.incoming.then(async () => {
    if (peers.get(from) !== peer || peer.pc.signalingState === 'closed') return;
    if (type === 'candidate') {
      if (peer.ignoreOffer) return;
      if (!peer.pc.remoteDescription) {
        if (!pendingCandidates.has(from)) pendingCandidates.set(from, []);
        if (pendingCandidates.get(from).length < 30) pendingCandidates.get(from).push(data);
      } else await peer.pc.addIceCandidate(data);
      return;
    }
    const collision = type === 'offer' &&
      (peer.makingOffer || (peer.pc.signalingState !== 'stable' && !peer.settingRemoteAnswer));
    const polite = state.socket.id < from;
    peer.ignoreOffer = !polite && collision;
    if (peer.ignoreOffer) return;
    peer.settingRemoteAnswer = type === 'answer';
    await peer.pc.setRemoteDescription({ type, sdp: data.sdp });
    peer.settingRemoteAnswer = false;
    await flushCandidates(from);
    tuneScreenSenders();
    if (type === 'offer') {
      await peer.pc.setLocalDescription(await peer.pc.createAnswer());
      sendSignal(from, 'answer', { sdp: peer.pc.localDescription.sdp });
    }
    if (peer.needsNegotiation && peer.pc.signalingState === 'stable') void offerTo(from);
  }).catch(() => { peer.settingRemoteAnswer = false;
    dockStatus('Falha ao conectar a mídia de um participante.'); });
  await peer.incoming;
}
function startSpeakingMeter() {
  if (!window.AudioContext || !stream?.getAudioTracks().length) return;
  try {
    audioContext = new AudioContext();
    const source = audioContext.createMediaStreamSource(stream);
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    speaking = false; speakingSentAt = 0; lastLoudAt = 0;
    speakingTimer = setInterval(() => {
      if (!active || !state.socket.connected) return;
      const now = Date.now();
      let loud = false;
      if (!muted && !forcedMuted) {
        analyser.getByteTimeDomainData(samples);
        let power = 0;
        for (const sample of samples) power += ((sample - 128) / 128) ** 2;
        loud = Math.sqrt(power / samples.length) > 0.04;
      }
      if (loud) lastLoudAt = now;
      // Segura o "falando" por um instante para não piscar entre palavras e só avisa
      // o servidor quando o estado muda (antes eram ~3 mensagens por segundo).
      const next = !muted && !forcedMuted && now - lastLoudAt < 700;
      if (next === speaking || now - speakingSentAt < 300) return;
      speaking = next; speakingSentAt = now;
      state.socket.emit('voice:speaking', { speaking: next });
    }, 150);
  } catch { /* A chamada funciona mesmo sem indicador de fala. */ }
}
function personStatus(person) {
  return person.sharing ? 'Compartilhando a tela' : person.forcedMuted ? 'Silenciado pela moderação' :
    person.muted ? 'Microfone desligado' : person.speaking ? 'Falando' : 'Ouvindo';
}
// Atualiza só a linha de quem começou ou parou de falar, sem recriar a lista
// (recriar fazia o controle de volume escapar do dedo durante o arraste).
function updateSpeaking(person) {
  const row = [...$('voice-participant-list').children].find(item => item.dataset.socketId === person.socketId);
  if (!row) return;
  row.classList.toggle('speaking', !!person.speaking);
  const label = row.querySelector('.voice-person small');
  if (label) label.textContent = personStatus(person);
}
function renderParticipants() {
  const list = $('voice-participant-list'); list.replaceChildren();
  $('voice-dock-count').textContent = `${participants.length} ${participants.length === 1 ? 'participante' : 'participantes'}`;
  for (const person of participants) {
    const row = element('div', '', 'voice-participant');
    row.dataset.socketId = person.socketId;
    row.classList.toggle('speaking', !!person.speaking);
    const avatar = element('span', person.username.slice(0, 1).toUpperCase(), 'voice-avatar');
    if (person.avatar) { const img = document.createElement('img'); img.src = person.avatar;
      img.alt = ''; avatar.replaceChildren(img); }
    const name = element('div', '', 'voice-person');
    name.append(element('strong', person.username), element('small', personStatus(person)));
    row.append(avatar, name);
    if (person.socketId !== state.socket.id) {
      const peer = peers.get(person.socketId);
      if (peer) peer.audio.muted = peer.locallyMuted || !!person.forcedMuted;
      const volume = document.createElement('input'); volume.type = 'range'; volume.min = '0';
      volume.max = '100'; volume.value = String(peer?.volume ?? 100);
      volume.setAttribute('aria-label', `Volume de ${person.username}`);
      volume.addEventListener('input', () => {
        const current = peers.get(person.socketId); if (!current) return;
        current.volume = Number(volume.value); current.audio.volume = current.volume / 100;
      });
      const volumeLabel = element('label', 'Volume'); volumeLabel.append(volume);
      const localMute = element('button', peer?.locallyMuted ? 'Ouvir' : 'Silenciar');
      localMute.type = 'button';
      localMute.addEventListener('click', () => {
        const current = peers.get(person.socketId); if (!current) return;
        current.locallyMuted = !current.locallyMuted;
        current.audio.muted = current.locallyMuted || !!person.forcedMuted;
        localMute.textContent = current.locallyMuted ? 'Ouvir' : 'Silenciar';
      });
      row.append(volumeLabel, localMute);
      if (canModerate) {
        const force = element('button', person.forcedMuted ? 'Liberar mic' : 'Moderar mic');
        force.type = 'button';
        force.addEventListener('click', () => moderate(person.socketId,
          person.forcedMuted ? 'unmute' : 'mute', force));
        const remove = element('button', 'Remover'); remove.type = 'button';
        remove.addEventListener('click', () => moderate(person.socketId, 'remove', remove));
        row.append(force, remove);
      }
    }
    list.append(row);
  }
}
async function moderate(targetSocketId, action, button) {
  button.disabled = true;
  try { await emit('voice:moderate', { voiceRoomId: active.room.id, targetSocketId, action }); dockStatus(''); }
  catch (error) { dockStatus(error.message); button.disabled = false; }
}
function showDock(room) {
  $('voice-dock-title').textContent = room.name;
  $('voice-dock').classList.remove('hidden');
  document.body.classList.add('voice-active');
  syncProjectionOption();
  updateMuteButton();
  updateScreenView();
}
function updateMuteButton() {
  const button = $('voice-dock-mute');
  button.textContent = !stream?.getAudioTracks().length ? 'Só ouvindo' :
    forcedMuted ? 'Mic bloqueado' : muted ? '🔇 Ativar mic' : '🎙 Desligar mic';
  button.disabled = forcedMuted || !stream?.getAudioTracks().length;
  button.setAttribute('aria-pressed', String(muted || forcedMuted));
  stream?.getAudioTracks().forEach(track => { track.enabled = !muted && !forcedMuted; });
}
async function joinVoice(voiceRoomId, listenOnly = false, startMuted = false) {
  if (active || creating) return;
  creating = true;
  status(listenOnly ? 'Entrando para assistir...' : 'Solicitando acesso ao microfone...');
  try {
    if (!window.RTCPeerConnection || (!listenOnly && !navigator.mediaDevices?.getUserMedia))
      throw new Error('Seu navegador não permite chamadas de voz neste contexto.');
    stream = listenOnly ? new MediaStream() : await navigator.mediaDevices.getUserMedia({ audio: {
      echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    const joined = await emit('voice:join', { voiceRoomId });
    active = { room: joined.room, iceServers: joined.iceServers || [] };
    muted = joined.self.muted; forcedMuted = joined.self.forcedMuted;
    if (listenOnly || (startMuted && !forcedMuted)) {
      await emit('voice:self-mute', { muted: true });
      muted = true;
      joined.self.muted = true;
    }
    participants = [joined.self, ...joined.peers];
    showDock(joined.room); renderParticipants(); startSpeakingMeter();
    await Promise.all(joined.peers.map(peer => offerTo(peer.socketId)));
    flushScreenSignals();
    status(''); dockStatus('');
    await loadRooms();
  } catch (error) {
    if (active) endVoice();
    else stopMedia();
    status(error.name === 'NotAllowedError' ? 'Permita o microfone para entrar na chamada.' : error.message);
  } finally { creating = false; }
}
export function initializeVoice() {
  $('voice-create-form').addEventListener('submit', async event => {
    event.preventDefault();
    const button = event.currentTarget.querySelector('button[type=submit]'); button.disabled = true;
    try {
      const result = await emit('voice:create', { roomId: state.roomId,
        name: $('voice-room-name').value.trim(), linkProjection: $('voice-link-projection').checked });
      $('voice-room-name').value = ''; $('voice-link-projection').checked = false;
      await loadRooms(); await joinVoice(result.voiceRoomId);
    } catch (error) { status(error.message); }
    finally { button.disabled = false; }
  });
  $('voice-dock-mute').addEventListener('click', async () => {
    if (!active || forcedMuted || !stream?.getAudioTracks().length) return;
    const button = $('voice-dock-mute'); button.disabled = true;
    try { const result = await emit('voice:self-mute', { muted: !muted });
      muted = result.muted; updateMuteButton(); dockStatus(''); }
    catch (error) { dockStatus(error.message); button.disabled = false; }
  });
  $('voice-dock-leave').addEventListener('click', () => { rejoin = null; endVoice(); });
  $('voice-screen-share').addEventListener('click', () => {
    if (screenStream || nativeSharing) stopScreenShare();
    else void startScreenShare();
  });
  $('voice-screen-watch').addEventListener('click', () => {
    viewerDismissed = false; viewerMinimized = false;
    updateScreenView();
  });
  $('voice-screen-close').addEventListener('click', () => {
    viewerDismissed = true;
    if (document.pictureInPictureElement === $('voice-screen-video'))
      void document.exitPictureInPicture().catch(() => {});
    if (document.fullscreenElement === $('voice-screen-view')) void document.exitFullscreen();
    updateScreenView();
  });
  $('voice-screen-minimize').addEventListener('click', () => {
    viewerMinimized = !viewerMinimized;
    if (viewerMinimized && document.fullscreenElement === $('voice-screen-view'))
      void document.exitFullscreen();
    updateScreenView();
  });
  $('voice-screen-fullscreen').addEventListener('click', async () => {
    try {
      if (document.fullscreenElement === $('voice-screen-view')) await document.exitFullscreen();
      else {
        viewerMinimized = false;
        updateScreenView();
        await $('voice-screen-view').requestFullscreen();
      }
    } catch { dockStatus('Tela cheia indisponível neste dispositivo.'); }
  });
  $('voice-screen-theater').addEventListener('click', () => {
    if (document.fullscreenElement === $('voice-screen-view')) void document.exitFullscreen();
    viewerMinimized = false;
    setTheater(!viewerTheater);
    updateScreenView();
  });
  $('voice-screen-pip').addEventListener('click', async () => {
    const video = $('voice-screen-video');
    try {
      if (document.pictureInPictureElement === video) await document.exitPictureInPicture();
      else { await video.requestPictureInPicture(); setTheater(false); }
    } catch { dockStatus('A janela flutuante não está disponível agora.'); }
  });
  $('voice-screen-video').addEventListener('dblclick', () => $('voice-screen-fullscreen').click());
  $('voice-screen-volume').value = String(screenVolume);
  $('voice-screen-volume').addEventListener('input', event => {
    screenVolume = Number(event.target.value);
    localStorage.setItem('purpScreenVolume', String(screenVolume));
    for (const peer of peers.values()) {
      peer.screenAudio.volume = screenVolume / 100;
      if (peer.nativeGain) peer.nativeGain.gain.value = screenVolume / 100;
    }
  });
  $('voice-screen-mode').value = screenMode;
  $('voice-screen-mode').addEventListener('change', event => {
    screenMode = event.target.value === 'detail' ? 'detail' : 'motion';
    localStorage.setItem('purpScreenMode', screenMode);
    if (screenStream) { applyScreenHints(screenStream); tuneScreenSenders(); }
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && viewerTheater && !document.fullscreenElement) setTheater(false);
  });
  $('voice-dock-expand').addEventListener('click', () => {
    const expanded = $('voice-dock-body').classList.toggle('hidden') === false;
    if (!expanded) setTheater(false);
    $('voice-dock-expand').textContent = expanded ? 'Recolher' : 'Expandir';
    $('voice-dock-expand').setAttribute('aria-expanded', String(expanded));
    if (expanded) for (const peer of peers.values()) {
      peer.audio.play().catch(() => {});
      if (peer.screenAudio.srcObject) peer.screenAudio.play().catch(() => {});
      if (peer.nativeAudioContext?.state === 'suspended')
        void peer.nativeAudioContext.resume().catch(() => {});
    }
  });
  $('voice-video-volume').addEventListener('input', event => {
    if (active?.room.linkedLiveId === state.currentLiveId && state.player?.setVolume)
      state.player.setVolume(Number(event.target.value));
  });
  state.socket.on('room-permissions', ({ roomId, role }) => {
    if (roomId !== state.roomId) return;
    canModerate = role === 'OWNER' || role === 'CO_ADMIN';
    $('voice-create-form').classList.toggle('hidden', !canModerate);
    void loadRooms();
    // Depois de uma queda rápida da internet, volta sozinho para a mesma chamada.
    if (rejoin && !active && !creating) {
      const previous = rejoin; rejoin = null;
      if (previous.roomId === roomId && Date.now() < previous.until) {
        status('Voltando para a chamada...');
        void joinVoice(previous.voiceRoomId, previous.listenOnly, previous.muted);
      }
    }
  });
  state.socket.on('voice:rooms-updated', ({ roomId }) => {
    if (roomId === state.roomId) void loadRooms();
  });
  state.socket.on('voice:participants', ({ voiceRoomId, participants: members }) => {
    if (!active || active.room.id !== voiceRoomId || !Array.isArray(members)) return;
    participants = members;
    flushScreenSignals();
    for (const [id, peer] of peers) {
      if (peer.screenPc && !members.some(person => person.socketId === id && person.sharing)) {
        peer.screenPc.close(); peer.screenPc = null; peer.screenStream = null;
        stopNativeScreenAudio(peer);
      }
    }
    if (nativeSharing) for (const person of members)
      if (person.socketId !== state.socket.id) void nativeScreen.addViewer(person.socketId);
    renderParticipants();
    updateScreenView();
  });
  state.socket.on('voice:speaking', ({ voiceRoomId, socketId, speaking }) => {
    if (!active || active.room.id !== voiceRoomId) return;
    const person = participants.find(item => item.socketId === socketId);
    if (person) { person.speaking = speaking; updateSpeaking(person); }
  });
  state.socket.on('voice:signal', payload => {
    if (typeof payload?.type === 'string' && payload.type.startsWith('screen-'))
      void receiveNativeScreenSignal(payload).catch(() => dockStatus('Falha ao receber a tela do Android.'));
    else void receiveSignal(payload);
  });
  state.socket.on('voice:peer-left', ({ voiceRoomId, socketId }) => {
    if (active?.room.id === voiceRoomId) { closePeer(socketId);
      participants = participants.filter(item => item.socketId !== socketId); renderParticipants(); updateScreenView(); }
  });
  state.socket.on('voice:force-mute', ({ voiceRoomId, forcedMuted: force }) => {
    if (active?.room.id !== voiceRoomId) return;
    forcedMuted = !!force;
    if (forcedMuted) muted = true;
    updateMuteButton();
    dockStatus(forcedMuted ? 'A moderação desligou seu microfone.' : 'Seu microfone foi liberado.');
  });
  state.socket.on('voice:removed', ({ voiceRoomId, message }) => {
    if (active?.room.id === voiceRoomId) { rejoin = null; endVoice(false, message); }
  });
  state.socket.on('voice:closed', ({ voiceRoomId }) => {
    if (active?.room.id === voiceRoomId) { rejoin = null; endVoice(false, 'A sala de voz foi encerrada.'); }
  });
  state.socket.on('disconnect', () => {
    if (!active) return;
    rejoin = { roomId: active.room.roomId, voiceRoomId: active.room.id,
      listenOnly: !stream?.getAudioTracks().length, muted, until: Date.now() + 60000 };
    endVoice(false, 'Conexão perdida. Tentando voltar para a chamada...');
  });
  nativeScreen?.onStopped(() => {
    if (nativeSharing || nativeStarting) {
      nativeSharing = false; nativeStarting = false;
      if (active && state.socket.connected) state.socket.emit('voice:share', { sharing: false });
      updateScreenView();
      dockStatus('O compartilhamento de tela foi encerrado no Android.');
    }
  });
  nativeScreen?.onSignal(({ to, type, data }) => sendSignal(to, type, data));
  for (const event of ['live-state', 'live-started', 'live-ended'])
    state.socket.on(event, () => setTimeout(syncProjectionOption, 0));
  window.addEventListener('beforeunload', () => { stopScreenShare(false); stopMedia(); });
}
