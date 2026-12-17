import state from './state.js';
import dom from './dom.js';

const $ = id => document.getElementById(id);
const preferenceKey = 'floatingVideoEnabled';
const allowedPages = new Set(['/index.html', '/', '/perfil.html', '/editar-perfil.html', '/communities.html', '/room.html', '/admin.html', '/direct.html']);
let initialized = false;
let noticeTimer;
let mutedByPipClose = false;

export function floatingEnabled() {
  return localStorage.getItem(preferenceKey) !== 'false';
}

function notify(message) {
  const notice = $('mini-player-notice');
  notice.textContent = message;
  notice.classList.remove('hidden');
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => notice.classList.add('hidden'), 6000);
}

function resetPosition() {
  const player = dom.youtubeContainer;
  player.style.left = '';
  player.style.top = '';
  player.style.right = '';
  player.style.bottom = '';
}

export function syncMiniPlayer() {
  const player = dom.youtubeContainer;
  // Android: com vídeo da live na tela, sair do app abre a janela flutuante.
  window.PurpNativePip?.setAvailable(state.liveActive && player.classList.contains('active'));
  if (!state.liveActive) {
    player.classList.remove('mini-mode');
    resetPosition();
    $('mini-open').classList.add('hidden');
    return;
  }
  $('mini-open').classList.toggle('hidden', !player.classList.contains('active'));
  const room = $('current-room-title').textContent.trim() || 'a projeção';
  const playing = state.currentPlaylist.find(item => item.status === 'PLAYING');
  $('mini-player-tap').setAttribute('aria-label', `Voltar ao chat de ${room}${playing?.title ? ` · ${playing.title}` : ''}`);
}

export function showMiniPlayer() {
  if (!state.liveActive || !dom.youtubeContainer.classList.contains('active')) return;
  dom.youtubeContainer.classList.add('mini-mode');
  syncMiniPlayer();
}

export function hideMiniPlayer() {
  dom.youtubeContainer.classList.remove('mini-mode');
  resetPosition();
  syncMiniPlayer();
}

export function returnToProjection() {
  const view = $('site-view');
  view.classList.add('hidden');
  setSiteViewOpen(false);
  $('site-frame').removeAttribute('src');
  hideMiniPlayer();
}

function setSiteViewOpen(open) {
  // Com outra tela aberta por cima, o chat da sala não precisa ser desenhado
  // (nem as animações dele): sobra fôlego para a tela nova e para o vídeo.
  document.body.classList.toggle('site-view-open', open);
}

// Janela flutuante do Android: nela aparece só o vídeo. Se a pessoa fechar a
// janelinha, o som é cortado até ela voltar ao app.
function bindNativePip() {
  const native = window.PurpNativePip;
  if (!native) return;
  const restoreSound = () => {
    if (!mutedByPipClose) return;
    mutedByPipClose = false;
    try { state.player?.unMute?.(); } catch { /* Player indisponível. */ }
  };
  native.onChange(({ active, dismissed }) => {
    document.documentElement.classList.toggle('native-pip', active);
    if (active) { restoreSound(); return; }
    if (!dismissed) return;
    try {
      if (state.player?.isMuted?.() === false) { state.player.mute(); mutedByPipClose = true; }
    } catch { /* Player indisponível. */ }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !document.documentElement.classList.contains('native-pip')) restoreSound();
  });
}

export function openSitePage(address) {
  if (!state.liveActive || !floatingEnabled() || !dom.youtubeContainer.classList.contains('active')) return false;
  const url = new URL(address, location.href);
  if (url.origin !== location.origin || !allowedPages.has(url.pathname)) return false;
  if ((url.pathname === '/' || url.pathname === '/index.html') && url.searchParams.get('sala') === state.roomId) {
    returnToProjection();
    return true;
  }
  if ((url.pathname === '/' || url.pathname === '/index.html') && url.searchParams.has('sala')) url.searchParams.set('floatingGuest', '1');
  showMiniPlayer();
  $('site-view').classList.remove('hidden');
  setSiteViewOpen(true);
  $('site-frame').src = url.pathname + url.search + url.hash;
  return true;
}

export function projectionFinished() {
  const wasFloating = dom.youtubeContainer.classList.contains('mini-mode');
  if (!$('site-view').classList.contains('hidden')) returnToProjection();
  else hideMiniPlayer();
  if (wasFloating) notify('A projeção foi encerrada pelo host.');
}

// O mini player é só o vídeo, como no YouTube: tocar volta ao chat e
// arrastar muda o vídeo de lugar.
function bindTapAndDrag() {
  const handle = $('mini-player-tap');
  let drag = null;
  handle.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    const rect = dom.youtubeContainer.getBoundingClientRect();
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: rect.left, top: rect.top, moved: false };
    try { handle.setPointerCapture(event.pointerId); } catch { /* O gesto ainda pode ser acompanhado dentro do vídeo. */ }
  });
  handle.addEventListener('pointermove', event => {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 10) return;
    drag.moved = true;
    const width = dom.youtubeContainer.offsetWidth;
    const height = dom.youtubeContainer.offsetHeight;
    const left = Math.max(8, Math.min(innerWidth - width - 8, drag.left + dx));
    const top = Math.max(8, Math.min(innerHeight - height - 8, drag.top + dy));
    dom.youtubeContainer.style.left = `${left}px`;
    dom.youtubeContainer.style.top = `${top}px`;
    dom.youtubeContainer.style.right = 'auto';
    dom.youtubeContainer.style.bottom = 'auto';
  });
  handle.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId) return;
    const tapped = !drag.moved;
    drag = null;
    if (tapped) returnToProjection();
  });
  handle.addEventListener('pointercancel', event => { if (drag?.id === event.pointerId) drag = null; });
  handle.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); returnToProjection(); }
  });
  window.addEventListener('resize', () => {
    if (dom.youtubeContainer.classList.contains('mini-mode')) resetPosition();
  });
}

export function initializeMiniPlayer() {
  if (initialized) return;
  initialized = true;
  $('floating-video-preference').checked = floatingEnabled();
  $('floating-video-preference').addEventListener('change', event => {
    localStorage.setItem(preferenceKey, String(event.target.checked));
    if (!event.target.checked && !$('site-view').classList.contains('hidden')) returnToProjection();
  });
  $('mini-open').addEventListener('click', showMiniPlayer);
  document.addEventListener('click', event => {
    const link = event.target.closest('a[href]');
    if (!link || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || link.target || link.hasAttribute('download')) return;
    if (openSitePage(link.href)) event.preventDefault();
  }, true);
  $('site-frame').addEventListener('load', () => {
    try {
      const url = new URL($('site-frame').contentWindow.location.href);
      if (url.origin === location.origin && (url.pathname === '/' || url.pathname === '/index.html') && url.searchParams.get('sala') === state.roomId) returnToProjection();
    } catch { /* Pages outside this origin keep the original projection isolated. */ }
  });
  window.addEventListener('message', event => {
    if (event.origin !== location.origin || event.source !== $('site-frame').contentWindow || event.data?.type !== 'floating-enter-room') return;
    const roomId = String(event.data.roomId || '');
    if (/^[a-z0-9_-]{1,50}$/.test(roomId)) openSitePage(`/index.html?sala=${encodeURIComponent(roomId)}`);
  });
  window.addEventListener('storage', event => {
    if (event.key === 'authToken' && !event.newValue) location.href = '/login.html';
  });
  bindTapAndDrag();
  bindNativePip();
  window.addEventListener('pagehide', () => window.PurpNativePip?.setAvailable(false));
}
