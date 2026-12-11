// Extras das salas: cargos com cor, aviso de modo lento, efeitos de entrada e reações flutuantes na projeção.
import state from './state.js';
import dom from './dom.js';

const REACTIONS = ['❤️', '😂', '🔥', '👏', '😮', '😢', '🎉', '💜'];
let roles = new Map();
let assignments = new Map();
let loadedRoom = null;

async function api(path) {
  const response = await fetch(path, { headers: { Authorization: `Bearer ${state.token}` } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'Falha ao carregar.');
  return data;
}

/* ---------- Cargos com cor ---------- */
function badgeFor(userId) {
  const role = roles.get(assignments.get(userId));
  if (!role) return null;
  const badge = document.createElement('span'); badge.className = 'pt-role-badge';
  badge.textContent = role.name; badge.style.setProperty('--role-color', role.color); badge.title = `Cargo: ${role.name}`;
  return badge;
}
function decorateRole(element) {
  if (!element.matches?.('.message[data-user-id]')) return;
  element.querySelector('.pt-role-badge')?.remove();
  const badge = badgeFor(element.dataset.userId);
  if (badge) element.querySelector('.message-user-info')?.append(badge);
}
function decorateAll() { for (const element of dom.messages.querySelectorAll('.message[data-user-id]')) decorateRole(element); }

/* ---------- Modo lento ---------- */
function slowModeNotice(seconds) {
  let notice = document.getElementById('pt-slowmode');
  if (!notice) {
    notice = document.createElement('p'); notice.id = 'pt-slowmode'; notice.className = 'pt-slowmode'; notice.setAttribute('role', 'status');
    document.getElementById('chat-typing')?.after(notice);
  }
  const staff = state.currentUser?.isSiteAdmin || ['OWNER', 'CO_ADMIN'].includes(state.roomRole);
  notice.hidden = !seconds;
  notice.textContent = seconds ? `🐢 Modo lento: uma mensagem a cada ${seconds >= 60 ? `${seconds / 60} min` : `${seconds} s`}${staff ? ' (a equipe não tem limite)' : ''}.` : '';
}

async function loadExtras() {
  const roomId = state.roomId;
  if (!roomId) return;
  try {
    const data = await api(`/api/rooms/${encodeURIComponent(roomId)}/extras`);
    if (roomId !== state.roomId) return;
    roles = new Map(data.roles.map(role => [role.id, role]));
    assignments = new Map(data.assignments.map(item => [item.userId, item.roleId]));
    loadedRoom = roomId;
    decorateAll(); slowModeNotice(data.slowModeSeconds);
  } catch { roles = new Map(); assignments = new Map(); slowModeNotice(0); }
}

/* ---------- Efeito de entrada ---------- */
const ENTRY_TEXT = { stars: '✨ {name} chegou trazendo as estrelas!', sakura: '🌸 {name} chegou entre pétalas!',
  fire: '🔥 {name} chegou pegando fogo!', thunder: '⚡ {name} chegou como um raio!' };
function entryEffect({ username, effect, self }) {
  document.querySelectorAll('.pt-entry').forEach(old => old.remove());
  const banner = document.createElement('div'); banner.className = `pt-entry pt-entry-${ENTRY_TEXT[effect] ? effect : 'stars'}`; banner.setAttribute('role', 'status');
  const label = document.createElement('span'); label.className = 'pt-entry-label';
  label.textContent = (ENTRY_TEXT[effect] || '✨ {name} chegou!').replace('{name}', self ? 'Você' : username);
  banner.append(label);
  for (let index = 0; index < 14; index += 1) {
    const particle = document.createElement('i'); particle.className = 'pt-entry-particle';
    particle.style.left = `${Math.random() * 100}%`; particle.style.animationDelay = `${Math.random() * 0.8}s`;
    banner.append(particle);
  }
  document.body.append(banner);
  setTimeout(() => banner.remove(), 4200);
}

/* ---------- Reações flutuantes na projeção ---------- */
function reactionLayer() {
  const stage = document.querySelector('#youtube-container .youtube-stage');
  if (!stage) return null;
  let layer = stage.querySelector('.pt-reaction-layer');
  if (!layer) { layer = document.createElement('div'); layer.className = 'pt-reaction-layer'; layer.setAttribute('aria-hidden', 'true'); stage.append(layer); }
  return layer;
}
function floatReaction(emoji) {
  const layer = reactionLayer();
  if (!layer || layer.childElementCount > 40) return;
  const bubble = document.createElement('span'); bubble.className = 'pt-float'; bubble.textContent = emoji;
  bubble.style.left = `${8 + Math.random() * 84}%`;
  bubble.style.setProperty('--drift', `${Math.round(Math.random() * 60 - 30)}px`);
  bubble.style.animationDuration = `${2.6 + Math.random() * 1.4}s`;
  layer.append(bubble);
  bubble.addEventListener('animationend', () => bubble.remove());
}
function reactionBar() {
  const container = document.getElementById('youtube-container');
  if (!container || container.querySelector('.pt-reaction-bar')) return;
  const bar = document.createElement('div'); bar.className = 'pt-reaction-bar'; bar.setAttribute('aria-label', 'Reagir ao vídeo');
  for (const emoji of REACTIONS) {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = emoji; button.setAttribute('aria-label', `Reagir com ${emoji}`);
    button.addEventListener('click', () => {
      if (!state.liveActive) return;
      state.socket.emit('projection-reaction', { roomId: state.roomId, emoji });
    });
    bar.append(button);
  }
  container.querySelector('.youtube-stage')?.after(bar);
}

export function initializeChatExtras() {
  reactionBar();
  new MutationObserver(records => {
    if (!roles.size || loadedRoom !== state.roomId) return;
    for (const record of records) for (const node of record.addedNodes) if (node.nodeType === 1) decorateRole(node);
  }).observe(dom.messages, { childList: true });
  state.socket.on('chat-history', () => { void loadExtras(); });
  state.socket.on('room-custom-roles-updated', ({ roomId }) => { if (roomId === state.roomId) void loadExtras(); });
  state.socket.on('room-rules-updated', ({ roomId, slowModeSeconds }) => { if (roomId === state.roomId) slowModeNotice(slowModeSeconds); });
  state.socket.on('room-permissions', () => { if (document.getElementById('pt-slowmode')?.textContent) void loadExtras(); });
  state.socket.on('room-entry-effect', payload => { if (payload.roomId === state.roomId) entryEffect(payload); });
  state.socket.on('projection-reaction', payload => { if (payload.roomId === state.roomId) floatReaction(payload.emoji); });
}
