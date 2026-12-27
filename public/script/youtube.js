import state from "./state.js";
import dom from "./dom.js";
import { syncMiniPlayer, hideMiniPlayer, returnToProjection } from './mini-player.js?v=13';
import { PlayerState, TwitchPlayer, describeMedia, isTwitch, jumpToLiveEdge, loadTwitch, playerIsLive } from './media-source.js';
import { isStreaming } from './streaming-source.js';
import { hideStreaming, initializeStreaming, showStreaming, streamingActive } from './streaming.js?v=2';

let apiPromise;
let playerPromise;
let playerHostMode = null;
// "youtube" ou "twitch": qual player está montado no palco agora.
let playerKind = null;
let loadedVideoId = null;
let syncReleaseTimer;
let latestSnapshot = null;
// Metade do tempo de ida e volta até o servidor: o quanto a posição recebida já está atrasada.
let syncLatency = 0;
const soundPreferenceKey = 'purpLiveSound';
const floatingGuest = window !== window.top && new URLSearchParams(window.location.search).has('floatingGuest');

function loadYouTubeAPI() {
  if (window.YT?.Player) return Promise.resolve();
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { previous?.(); resolve(); };
    if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      document.head.append(script);
    }
  });
  return apiPromise;
}

function holdSync() {
  state.isSyncing = true;
  window.clearTimeout(syncReleaseTimer);
  syncReleaseTimer = window.setTimeout(() => { state.isSyncing = false; }, 900);
}

function playerVisible() {
  return dom.youtubeContainer.classList.contains("active");
}

function teardownPlayer() {
  stopTimeUpdater();
  try { state.player?.destroy(); } catch { /* O player já foi removido. */ }
  state.player = null;
  state.playerReady = false;
  loadedVideoId = null;
  playerPromise = null;
  playerKind = null;
  // Recria o ponto de montagem do player (o do YouTube troca a div pelo iframe).
  dom.youtubeStage.querySelectorAll("#youtube-frame").forEach(element => element.remove());
  const frame = document.createElement("div");
  frame.id = "youtube-frame";
  dom.youtubeStage.prepend(frame);
}

function allowPlayerFeatures(iframe) {
  if (!iframe) return;
  const permissions = new Set((iframe.getAttribute('allow') || '').split(';').map(value => value.trim()).filter(Boolean));
  permissions.add('picture-in-picture');
  permissions.add('fullscreen');
  permissions.add('autoplay');
  iframe.setAttribute('allow', [...permissions].join('; '));
  iframe.allowFullscreen = true;
}

async function ensurePlayer(videoId, autoplay = false) {
  const kind = isTwitch(videoId) ? "twitch" : "youtube";
  const hostMode = Boolean(state.isLiveHost);
  if (state.player && (playerHostMode !== hostMode || playerKind !== kind)) teardownPlayer();
  if (state.playerReady && state.player) return;
  if (playerPromise) return playerPromise;
  playerHostMode = hostMode;
  playerKind = kind;
  dom.youtubeContainer.classList.toggle("twitch-mode", kind === "twitch");
  playerPromise = (kind === "twitch" ? loadTwitch() : loadYouTubeAPI()).then(() => new Promise((resolve) => {
    const onReady = () => {
      allowPlayerFeatures(state.player.getIframe());
      state.playerReady = true;
      resolve();
    };
    if (kind === "twitch") {
      state.player = new TwitchPlayer("youtube-frame", { key: videoId, autoplay, muted: true,
        events: { onReady, onStateChange: handlePlayerStateChange } });
      return;
    }
    state.player = new YT.Player("youtube-frame", {
      width: "100%", height: "100%",
      playerVars: {
        autoplay: 0, controls: hostMode ? 1 : 0,
        disablekb: hostMode ? 0 : 1, fs: 1,
        mute: 1, playsinline: 1, origin: window.location.origin,
      },
      events: {
        onReady,
        onStateChange: handlePlayerStateChange,
        onError: (event) => {
          console.error("Erro do YouTube:", event.data);
        },
      },
    });
  })).catch(error => {
    playerPromise = null; playerKind = null;
    console.error("Não foi possível carregar o player:", error);
  });
  return playerPromise;
}

function handlePlayerStateChange(event) {
  if (!state.playerReady || !state.player || !state.isLiveHost ||
      !state.liveActive || !state.socket.connected || !playerVisible() || state.isSyncing) return;
  if (event.data === PlayerState.PLAYING) {
    state.socket.emit("video-play", { roomId: state.roomId, currentTime: state.player.getCurrentTime() });
    startTimeUpdater();
  } else if (event.data === PlayerState.PAUSED) {
    stopTimeUpdater();
    state.socket.emit("video-pause", { roomId: state.roomId, currentTime: state.player.getCurrentTime() });
  } else if (event.data === PlayerState.ENDED) {
    stopTimeUpdater();
    state.socket.emit("video-ended", { roomId: state.roomId });
  }
}

export async function loadVideo(videoId, options = {}) {
  if (floatingGuest || !videoId || !state.liveActive) return;
  const currentTime = Math.max(0, Number(options.currentTime) || 0);
  const isPlaying = options.isPlaying !== false;
  if (isStreaming(videoId)) {
    // Netflix e afins tocam no site do próprio serviço, não no player do palco.
    if (state.player) teardownPlayer();
    state.pendingVideoState = null;
    latestSnapshot = null;
    showStreaming({ videoId, currentTime, isPlaying });
    updatePlayerButton();
    syncMiniPlayer();
    return;
  }
  hideStreaming();
  state.pendingVideoState = { videoId, currentTime, isPlaying };
  latestSnapshot = state.pendingVideoState;
  dom.youtubeContainer.classList.add("active");
  updatePlayerButton();
  syncMiniPlayer();
  await ensurePlayer(videoId, isPlaying);
  if (!state.liveActive || !state.playerReady) return;
  const pending = state.pendingVideoState;
  if (!pending || streamingActive()) return;
  // Se outra fonte (YouTube x Twitch) chegou enquanto o player carregava, monta o player certo.
  if ((isTwitch(pending.videoId) ? "twitch" : "youtube") !== playerKind) return loadVideo(pending.videoId, pending);
  state.pendingVideoState = null;
  holdSync();
  try {
    loadedVideoId = pending.videoId;
    if (pending.isPlaying) {
      // Canal da Twitch começa sempre no ao vivo.
      state.player.loadVideoById({ videoId: pending.videoId, startSeconds: describeMedia(pending.videoId).live ? 0 :
        pending.currentTime + (state.isLiveHost ? 0 : syncLatency) });
      if (state.isLiveHost) startTimeUpdater();
    } else {
      stopTimeUpdater();
      state.player.cueVideoById({ videoId: pending.videoId, startSeconds: pending.currentTime });
    }
    restoreViewerSound();
  } catch (error) { console.error("Não foi possível iniciar o vídeo:", error); }
}

// Quem já ativou o som não precisa tocar em "Ativar som" a cada vídeo novo.
function restoreViewerSound() {
  if (state.isLiveHost || !state.player?.unMute) return;
  if (sessionStorage.getItem(soundPreferenceKey) === '1' && navigator.userActivation?.hasBeenActive === true)
    state.player.unMute();
  dom.viewerSound.textContent = state.player.isMuted?.() === false ? "Silenciar" : "Ativar som";
}

export function applyVideoState(videoState) {
  if (floatingGuest || !videoState?.videoId || !state.liveActive) return;
  if (isStreaming(videoState.videoId)) return loadVideo(videoState.videoId, { ...videoState, isPlaying: Boolean(videoState.isPlaying) });
  latestSnapshot = videoState;
  if (!state.playerReady || loadedVideoId !== videoState.videoId || playerHostMode !== Boolean(state.isLiveHost)) {
    return loadVideo(videoState.videoId, videoState);
  }
  if (!playerVisible()) return;
  if (state.isLiveHost && !videoState.force) return;
  try {
    const target = Math.max(0, Number(videoState.currentTime) || 0) +
      (videoState.isPlaying && !state.isLiveHost ? syncLatency : 0);
    const difference = Math.abs(state.player.getCurrentTime() - target);
    const playerState = state.player.getPlayerState();
    const buffering = playerState === PlayerState.BUFFERING;
    const playing = playerState === PlayerState.PLAYING || buffering;
    // Em lives cada pessoa fica no "ao vivo" do próprio player: só play e pausa são sincronizados.
    const live = playerIsLive(state.player);
    // Enquanto o vídeo carrega, pular de novo só reinicia o carregamento (e o atraso
    // aumenta). Só corrige durante o carregamento se a diferença for grande.
    const tolerance = buffering ? 6 : 1;
    const seek = !live && difference > tolerance;
    if (seek || playing !== Boolean(videoState.isPlaying)) holdSync();
    if (seek) state.player.seekTo(target, true);
    if (videoState.isPlaying && !playing) {
      if (live) jumpToLiveEdge(state.player);
      state.player.playVideo();
    }
    if (!videoState.isPlaying && playing) state.player.pauseVideo();
    if (state.isLiveHost && videoState.force && videoState.isPlaying) startTimeUpdater();
  } catch (error) { console.error("Erro ao sincronizar vídeo:", error); }
}

export function startTimeUpdater() {
  stopTimeUpdater();
  if (!state.isLiveHost) return;
  state.timeUpdateInterval = window.setInterval(() => {
    if (!state.playerReady || !state.player || !state.liveActive ||
        !state.socket.connected || !playerVisible() || state.isSyncing || playerIsLive(state.player) ||
        state.player.getPlayerState() !== PlayerState.PLAYING) return;
    state.socket.emit("video-time-update", {
      roomId: state.roomId, currentTime: state.player.getCurrentTime(),
    });
  }, 2000);
}

export function stopTimeUpdater() {
  if (state.timeUpdateInterval) window.clearInterval(state.timeUpdateInterval);
  state.timeUpdateInterval = null;
}

export function setVideoControlAccess(allowed) {
  dom.viewerOverlay.classList.toggle("hidden", allowed);
  if (!allowed) dom.viewerSound.textContent = state.playerReady && !state.player?.isMuted() ? "Silenciar" : "Ativar som";
}

export function updatePlayerButton() {
  if (floatingGuest) { dom.togglePlayerButton.classList.add('hidden'); return; }
  dom.togglePlayerButton.classList.toggle("hidden", !state.liveActive);
  if (state.liveActive) dom.togglePlayerButton.textContent = playerVisible() ? "Ocultar vídeo" : "Mostrar vídeo";
}

export function stopPlayer() {
  hideStreaming();
  stopTimeUpdater();
  state.pendingVideoState = null;
  loadedVideoId = null;
  latestSnapshot = null;
  if (!state.playerReady || !state.player) return;
  holdSync();
  try { state.player.stopVideo(); } catch (error) { console.error("Erro ao parar vídeo:", error); }
}

function requestCurrentVideo(forceReload = false) {
  if (!state.liveActive || !state.socket.connected || streamingActive()) return;
  const sentAt = performance.now();
  state.socket.emit("video-sync-request", { roomId: state.roomId }, (response) => {
    const oneWay = Math.min(1, Math.max(0, (performance.now() - sentAt) / 2000));
    syncLatency = syncLatency ? syncLatency * 0.6 + oneWay * 0.4 : oneWay;
    if (response?.success && response.videoId) {
      if (forceReload) loadVideo(response.videoId, response);
      else applyVideoState({ ...response, force: true });
    }
  });
}

function togglePlayer(visible) {
  if (floatingGuest || !state.liveActive) return;
  if (!visible) hideMiniPlayer();
  dom.youtubeContainer.classList.toggle("active", visible);
  updatePlayerButton();
  syncMiniPlayer();
  if (visible) requestCurrentVideo();
  else stopTimeUpdater();
}

export function initializeYouTube() {
  if (!floatingGuest) initializeStreaming({ onTap: returnToProjection });
  dom.closeYT.addEventListener("click", () => togglePlayer(false));
  dom.btnYoutube?.addEventListener("click", () => togglePlayer(!playerVisible()));
  dom.togglePlayerButton.addEventListener("click", () => togglePlayer(!playerVisible()));
  dom.viewerSound.addEventListener("click", () => {
    if (!state.playerReady || !state.player || state.isLiveHost) return;
    if (state.player.isMuted()) state.player.unMute();
    else state.player.mute();
    sessionStorage.setItem(soundPreferenceKey, state.player.isMuted() ? '0' : '1');
    if (latestSnapshot?.isPlaying && state.player.getPlayerState() !== PlayerState.PLAYING) state.player.playVideo();
    dom.viewerSound.textContent = state.player.isMuted() ? "Ativar som" : "Silenciar";
  });
  window.addEventListener("pagehide", () => { state.liveActive = false; stopTimeUpdater(); });
  // Navegadores atrasam vídeos em abas escondidas: ao voltar, sincroniza na hora.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && playerVisible() && !state.isLiveHost) requestCurrentVideo();
  });
  // Mede de novo o atraso de rede de tempos em tempos (e corrige a posição junto).
  window.setInterval(() => {
    if (state.liveActive && playerVisible() && !state.isLiveHost && document.visibilityState === "visible")
      requestCurrentVideo();
  }, 30000);
  state.socket.on("video-sync", (snapshot) => {
    if (!state.liveActive || !snapshot?.videoId || !playerVisible()) return;
    if (!state.isLiveHost) applyVideoState(snapshot);
  });
}
