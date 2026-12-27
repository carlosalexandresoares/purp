// Netflix, Crunchyroll, HBO Max e Prime Video no "assistir junto".
//
// O app (Android ou Windows) abre o site oficial do serviço e cada pessoa entra com a própria
// conta. A página do serviço avisa o que está tocando; aqui o apresentador repassa isso à sala e
// quem assiste recebe a posição combinada. A correção fina fica em streaming-driver.js.
import state from './state.js';
import dom from './dom.js';
import { STREAMING, describeStreaming, parseStreamingLink } from './streaming-source.js';

const native = window !== window.top ? null : window.PurpStreaming ||
  (window.purpDesktop?.streaming ? { mode: 'window', ...window.purpDesktop.streaming } : null);
const DOWNLOAD_HINT = 'Netflix, Crunchyroll, HBO Max e Prime Video funcionam no app do Purp para Android ou Windows.';

// No site não há como comandar o serviço: oferece o app do aparelho da pessoa.
function appDownload() {
  if (/Android/i.test(navigator.userAgent)) return { label: 'Baixar o app para Android', href: '/downloads.html' };
  if (/Windows/i.test(navigator.userAgent)) return { label: 'Baixar o app para Windows', href: '/downloads/windows' };
  return null;
}

let service = null;       // Serviço no palco agora.
let roomKey = null;       // Vídeo combinado com a sala.
let snapshot = null;      // { playing, time, at } recebido do servidor.
let opened = false;       // O serviço está aberto neste aparelho.
let page = null;          // Página principal do serviço: { key, title }.
let video = null;         // Estado do player, venha da página ou de um quadro dela.
let videoFrame = null;
let videoSeenAt = 0;
let latency = 0;
let selecting = false;
let sent = { playing: null, at: 0, time: 0 };
let sentTitle = '';
let lastSyncAt = 0;
let lastRect = '';
let timers = [];

export const streamingAvailable = () => Boolean(native);
export const streamingActive = () => Boolean(service);

const isHost = () => Boolean(state.isLiveHost);
const roomTitle = () => state.currentPlaylist.find(item => item.status === 'PLAYING')?.title || '';
// "Título · T1 E5 Nome": o Prime Video usa o mesmo endereço para a temporada inteira.
function episodeOf(title) {
  const numbers = String(title || '').split(' · ').slice(1).join(' ').match(/(\d+)\D+(\d+)/);
  return numbers ? `${Number(numbers[1])}x${Number(numbers[2])}` : null;
}
function wrongEpisode() {
  if (service !== 'prime') return false;
  const here = episodeOf(page?.title), there = episodeOf(roomTitle());
  return Boolean(here && there && here !== there);
}
const onRoomVideo = () => Boolean(page?.key && page.key === roomKey);

// ---- Faixa e palco -------------------------------------------------------

const element = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};
function actionButton(text, handler, primary = false) {
  const button = element('button', `live-button${primary ? ' live-button-primary' : ''}`, text);
  button.type = 'button';
  button.addEventListener('click', handler);
  return button;
}

let ui = null;
function buildUi() {
  if (ui) return ui;
  const card = element('div', 'streaming-card');
  const logo = element('img', 'streaming-card-logo');
  const text = element('p', 'streaming-card-text');
  const openButton = actionButton('Entrar e assistir', openHere, true);
  card.append(logo, text, openButton);
  const download = native ? null : appDownload();
  if (download) {
    const link = element('a', 'live-button live-button-primary streaming-download', download.label);
    link.href = download.href;
    link.target = '_blank';
    link.rel = 'noopener';
    card.append(link);
  }
  const bar = element('div', 'streaming-bar');
  const status = element('span', 'streaming-status');
  status.setAttribute('role', 'status');
  const goButton = actionButton('Ir para o vídeo', goToRoomVideo, true);
  const expandButton = actionButton(native?.mode === 'window' ? 'Mostrar janela' : 'Ampliar', () => native?.expand());
  bar.append(status, goButton, expandButton);
  dom.youtubeStage.append(card);
  dom.youtubeStage.after(bar);
  ui = { card, logo, text, openButton, bar, status, goButton, expandButton };
  return ui;
}

function statusText() {
  const name = STREAMING[service].name;
  if (isHost()) {
    if (!roomKey) return `Escolha o que assistir na ${name}: quando tocar, aparece para a sala.`;
    if (!page?.key) return 'Volte ao vídeo para a sala continuar.';
    if (video?.ad) return 'Anúncio na sua conta: a sala espera acabar.';
    return video && !video.paused ? 'Você controla: tocando para a sala.' : 'Você controla: pausado para a sala.';
  }
  if (!page?.key) return `Entre na sua conta da ${name} e toque em "Ir para o vídeo".`;
  if (!onRoomVideo()) return 'Você está em outro vídeo.';
  if (wrongEpisode()) return `Abra o mesmo episódio do apresentador: ${roomTitle()}`;
  if (!video?.hasVideo) return service === 'prime' ? 'Toque em assistir para entrar em sincronia.' : 'Carregando o vídeo...';
  if (video.ad) return 'Anúncio na sua conta: sincroniza quando acabar.';
  if (video.blocked) return 'Toque no vídeo uma vez para liberar.';
  if (!snapshot?.playing) return 'Pausado pelo apresentador.';
  return Math.abs(video.gap || 0) < 1 ? 'Sincronizado com o apresentador.' : 'Sincronizando...';
}

function render() {
  if (!service) return;
  const { logo, text, openButton, bar, status, goButton, card } = buildUi();
  const info = STREAMING[service];
  if (logo.getAttribute('src') !== info.logo) { logo.src = info.logo; logo.alt = info.name; }
  const title = roomTitle();
  const host = state.currentLiveHost?.username || 'O apresentador';
  text.textContent = !native
    ? appDownload() ? `Para assistir junto na ${info.name}, abra esta sala pelo app do Purp. Pelo site não dá para sincronizar.`
      : `${info.name} só sincroniza no app do Purp para Android ou Windows.`
    : opened
    ? native.mode === 'window' ? `${info.name} aberta em outra janela.` : 'Abrindo...'
    : isHost() ? `Abra a ${info.name} para continuar.`
      : `${host} está assistindo${title ? `: ${title}` : ` na ${info.name}`}. Entre com a sua conta para assistir junto.`;
  openButton.classList.toggle('hidden', !native || opened);
  openButton.textContent = isHost() ? `Abrir ${info.name}` : 'Entrar e assistir';
  bar.classList.toggle('hidden', !opened);
  card.dataset.service = service;
  if (opened) {
    const message = statusText();
    if (status.textContent !== message) status.textContent = message;
    goButton.classList.toggle('hidden', !roomKey || onRoomVideo());
  }
}

// ---- Abrir, sincronizar e fechar ----------------------------------------

function forgetPage() { page = null; video = null; videoFrame = null; videoSeenAt = 0; }

function openAddress(url) {
  forgetPage();
  opened = true;
  startTimers();
  native.open(url).catch(error => {
    opened = false;
    window.alert(error?.message || `Não foi possível abrir a ${STREAMING[service]?.name || 'página'}.`);
    render();
  });
  render();
}
function openHere() {
  if (native && service) openAddress(roomKey ? describeStreaming(roomKey).url : STREAMING[service].home);
}
function goToRoomVideo() { if (roomKey) openHere(); }

function pushSync() {
  if (!native || !opened) return;
  lastSyncAt = performance.now();
  if (isHost()) { native.sync({ role: 'host' }); return; }
  if (!snapshot || !onRoomVideo() || wrongEpisode()) { native.sync({ role: 'idle' }); return; }
  const elapsed = snapshot.playing ? (performance.now() - snapshot.at) / 1000 : 0;
  native.sync({ role: 'viewer', playing: snapshot.playing, time: snapshot.time + elapsed });
}

// O apresentador escolheu um serviço pelo logo: abre o catálogo dele.
export function openService(name) {
  if (!Object.hasOwn(STREAMING, name)) return;
  if (!native) return DOWNLOAD_HINT;
  service = name; roomKey = null; snapshot = null; sentTitle = '';
  sent = { playing: null, at: 0, time: 0 };
  showStage();
  openAddress(STREAMING[name].home);
}

function showStage() {
  dom.youtubeContainer.classList.add('active', 'streaming-mode');
  dom.youtubeContainer.classList.remove('twitch-mode');
  render();
}

// Vídeo da sala (novo, retomado ou corrigido pelo servidor).
export function showStreaming({ videoId, currentTime, isPlaying }) {
  const media = describeStreaming(videoId);
  if (!media) return;
  const changed = roomKey !== videoId;
  roomKey = videoId;
  service = media.service;
  snapshot = { playing: Boolean(isPlaying), at: performance.now(),
    time: Math.max(0, Number(currentTime) || 0) + (isPlaying ? latency : 0) };
  if (changed) { sent = { playing: null, at: 0, time: 0 }; sentTitle = ''; }
  startTimers();
  showStage();
  // Quem já abriu o serviço acompanha a troca de episódio sozinho.
  if (changed && opened && page?.key !== videoId) openAddress(media.url);
  else pushSync();
}

export function hideStreaming() {
  if (!service) return;
  service = null; roomKey = null; snapshot = null; opened = false; lastRect = '';
  forgetPage();
  timers.forEach(window.clearInterval); timers = [];
  dom.youtubeContainer.classList.remove('streaming-mode');
  ui?.card.remove(); ui?.bar.remove(); ui = null;
  native?.close();
}

// ---- Apresentador: repassa o próprio player para a sala -------------------

async function reportHost() {
  if (!isHost() || !state.liveActive || !state.socket.connected || selecting) return;
  const now = performance.now();
  // Só conta como escolhido quando o vídeo existe de verdade (e não ao passear pelo catálogo).
  if (page?.key && video?.hasVideo && (page.key !== roomKey || (page.title && page.title !== sentTitle))) {
    const key = page.key;
    const title = page.title;
    selecting = true;
    const result = await new Promise(resolve => state.socket.timeout(10000).emit('stream-select',
      { roomId: state.roomId, videoId: key, title: title || STREAMING[service].name },
      (error, response) => resolve(error ? null : response)));
    selecting = false;
    if (!result?.success || !service) return;
    if (key !== roomKey) sent = { playing: null, at: 0, time: 0 };
    roomKey = key;
    sentTitle = title;
    render();
  }
  if (!roomKey) return;
  const watching = onRoomVideo() && Boolean(video?.hasVideo) && !video.ended;
  const playing = watching && !video.paused && !video.stalled && !video.ad;
  // A posição foi medida há pouco: soma o que passou até agora e a ida até o servidor.
  const time = watching && !video.ad ? video.time + (playing ? (now - videoSeenAt) / 1000 + latency : 0) : sent.time;
  const moved = Math.abs(time - sent.time) > 0.5;
  if (playing !== sent.playing || (!playing && moved)) {
    state.socket.emit(playing ? 'video-play' : 'video-pause', { roomId: state.roomId, currentTime: time });
  } else if (playing && now - sent.at >= 2000) {
    state.socket.emit('video-time-update', { roomId: state.roomId, currentTime: time });
  } else return;
  sent = { playing, at: now, time };
}

function onNativeState(message) {
  if (!service || !opened || !message) return;
  const now = performance.now();
  const wasReady = onRoomVideo() && video?.hasVideo;
  if (message.top) {
    const key = parseStreamingLink(String(message.url || ''));
    if (page && page.key !== key) { video = null; videoFrame = null; }
    page = { key, title: String(message.title || '') };
  }
  // O player pode estar num quadro dentro da página: vale o quadro que tem o vídeo.
  if (message.hasVideo || !video || videoFrame === message.frame || now - videoSeenAt > 2500) {
    video = { ...message, time: Number(message.time) || 0, gap: Number(message.gap) || 0 };
    videoFrame = message.frame;
    videoSeenAt = now;
  }
  render();
  if (isHost()) void reportHost();
  else if (!wasReady || now - lastSyncAt > 2000) pushSync();
}

// ---- Relógios e posição do vídeo na tela ---------------------------------

function measureLatency() {
  if (!state.liveActive || !state.socket.connected || !service) return;
  const sentAt = performance.now();
  state.socket.emit('video-sync-request', { roomId: state.roomId }, response => {
    const oneWay = Math.min(1, (performance.now() - sentAt) / 2000);
    latency = latency ? latency * 0.6 + oneWay * 0.4 : oneWay;
    if (response?.success && !isHost() && response.videoId && describeStreaming(response.videoId)) showStreaming(response);
  });
}

// No Android o serviço fica por cima do palco: acompanha a posição dele e some se algo o cobrir.
function syncRect() {
  if (!opened || !native?.setRect) return;
  const box = dom.youtubeStage.getBoundingClientRect();
  const clip = dom.youtubeContainer.getBoundingClientRect();
  const top = Math.max(box.top, clip.top), bottom = Math.min(box.bottom, clip.bottom, innerHeight);
  const hit = document.elementFromPoint(box.left + box.width / 2, (top + bottom) / 2);
  const visible = box.width > 40 && bottom - top > 40 && Boolean(hit && dom.youtubeContainer.contains(hit));
  const rect = { visible, x: Math.round(box.left), y: Math.round(top), width: Math.round(box.width),
    height: Math.round(bottom - top), mini: dom.youtubeContainer.classList.contains('mini-mode') };
  const text = JSON.stringify(rect);
  if (text !== lastRect) { lastRect = text; native.setRect(rect); }
}

function startTimers() {
  if (timers.length) return;
  measureLatency();
  timers = [window.setInterval(measureLatency, 15000), window.setInterval(syncRect, 200),
    window.setInterval(() => { if (isHost()) void reportHost(); }, 1000)];
}

export function initializeStreaming({ onTap }) {
  if (!native) return;
  native.onState(onNativeState);
  native.onTap?.(onTap);
  native.onClosed(() => {
    if (!service || !opened) return;
    opened = false;
    forgetPage();
    if (isHost()) void reportHost();
    render();
  });
  state.socket.on('playlist-updated', () => { if (service) { render(); if (!isHost()) pushSync(); } });
  window.addEventListener('pagehide', () => native.close());
}
