import { initDirectMedia } from './direct-media.js?v=3';
import { soundOn, setSound, playSound } from './chat-sound.js?v=1';
import { watchDaySeparators } from './day-separators.js?v=1';
import { preparePhoto } from './photo-prep.js?v=1';
import { openForward, inlineEdit, messageFlags, canEdit, openActionMenu, bindMessageMenu } from './message-tools.js?v=2';

const $ = id => document.getElementById(id);
const token = localStorage.getItem('authToken');
if (!token) location.replace('/login.html');
const shell = document.querySelector('.dm-shell');
const socket = io({ auth: { token } });
const directMedia = initDirectMedia(socket, () => selected);
window.ChatNotificationBadge?.attachSocket(socket);
let conversations = [];
let selected = null;
let tab = 'chats';
let listPage = 1;
let before = null;
let hasOlder = false;
let loadingOlder = false;
let currentSearch = '';
let currentSearchFilters = {};
let replyTo = null;
let currentUser = null;
let typingTimer = null;
let typingClearTimer = null;
let recorder = null;
let recordedChunks = [];
let connectedOnce = false;
const mediaUrls = new Map();
// Mensagens da conversa aberta, por id real ou "tmp-<clientKey>" enquanto não confirmadas.
const messages = new Map();
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

async function request(path, options = {}) {
  const response = await fetch(`/api/direct${path}`, { ...options, headers: {
    Authorization: `Bearer ${token}`,
    ...(options.body instanceof FormData ? {} : options.body ? { 'Content-Type': 'application/json' } : {}),
  } });
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) throw new Error('Servidor indisponível. Atualize a página.');
  const data = await response.json();
  if (response.status === 401) {
    localStorage.removeItem('authToken');
    location.replace('/login.html');
    throw new Error('Sua sessão expirou. Entre novamente.');
  }
  if (!response.ok) throw new Error(data.message || 'Não foi possível concluir a operação.');
  return data;
}

// Envio de arquivo com progresso (fetch não informa o progresso do upload).
function uploadWithProgress(path, form, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/direct${path}`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.upload.addEventListener('progress', event => { if (event.lengthComputable) onProgress(event.loaded / event.total); });
    xhr.addEventListener('load', () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText); } catch { /* resposta não JSON */ }
      if (xhr.status === 401) { localStorage.removeItem('authToken'); location.replace('/login.html'); }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new Error(data.message || 'Não foi possível enviar o arquivo.'));
    });
    xhr.addEventListener('error', () => reject(new Error('Sem conexão. Toque na mensagem para reenviar.')));
    xhr.send(form);
  });
}

function newKey() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
const viewing = () => document.visibilityState === 'visible';
const isMobile = () => matchMedia('(pointer: coarse)').matches;
const keyOf = message => message.pending || message.failed ? `tmp-${message.clientKey}` : message.id;

function status(message, target = 'dm-chat-status') { $(target).textContent = message; }
function avatar(user) {
  const element = document.createElement('span'); element.className = 'dm-row-avatar';
  if (user.avatar) { const image = document.createElement('img'); image.src = user.avatar; image.alt = ''; element.append(image); }
  else element.textContent = user.username.slice(0, 1).toUpperCase();
  if (user.online) { const dot = document.createElement('i'); dot.className = 'dm-online-dot'; dot.setAttribute('aria-label', 'online'); element.append(dot); }
  // Moldura comprada na loja em volta do avatar (a bolinha de online continua por cima).
  if (user.frame && window.PurpFrames) return window.PurpFrames.frameAvatar(element, user.frame);
  return element;
}
function readableType(message) {
  if (!message) return 'Nenhuma mensagem';
  if (message.deletedAt) return 'Mensagem excluída';
  return message.type === 'AUDIO' ? 'Áudio' : message.type === 'STICKER' ? 'Figurinha' :
    message.type === 'IMAGE' ? 'Imagem' : message.content;
}
const time = value => new Date(value).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
function lastSeenText(value) {
  if (!value) return '';
  const date = new Date(value);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 86400000);
  if (days <= 0) return `visto por último hoje às ${time(date)}`;
  if (days === 1) return `visto por último ontem às ${time(date)}`;
  return `visto por último em ${date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${time(date)}`;
}
function presenceText(other) {
  const label = { AWAY: 'Ausente', BUSY: 'Ocupado' }[other.presenceStatus];
  const main = other.online ? ['online', label].filter(Boolean).join(' • ') : lastSeenText(other.lastSeenAt);
  return [main, other.statusText].filter(Boolean).join(' • ');
}
// ✓ enviada • ✓✓ entregue • ✓✓ destacado lida
function tick(message) {
  if (message.pending) return { text: '🕓', label: 'Enviando', cls: 'pending' };
  if (message.failed) return { text: '!', label: 'Não enviada. Toque para reenviar', cls: 'failed' };
  if (message.readAt) return { text: '✓✓', label: 'Lida', cls: 'read' };
  if (message.deliveredAt) return { text: '✓✓', label: 'Entregue', cls: 'delivered' };
  return { text: '✓', label: 'Enviada', cls: 'sent' };
}
function tickElement(message) {
  const info = tick(message);
  const element = document.createElement('span'); element.className = `dm-tick ${info.cls}`;
  element.textContent = info.text; element.title = info.label; element.setAttribute('aria-label', info.label);
  return element;
}

/* ---------- Lista de conversas ---------- */
let listTimer = null;
function scheduleList() { clearTimeout(listTimer); listTimer = setTimeout(() => loadConversations(), 250); }
async function loadConversations(append = false) {
  try {
    if (!append) listPage = 1;
    const query = new URLSearchParams({ archived: String(tab === 'archived'), search: $('dm-search').value, page: String(listPage) });
    const data = await request(`/conversations?${query}`);
    conversations = append ? [...conversations, ...data.conversations] : data.conversations;
    $('dm-list-more').classList.toggle('hidden', !data.hasMore);
    if (data.hasMore) listPage = data.nextPage;
    renderList();
  } catch (error) { status(error.message, 'dm-list-status'); }
}
function renderList() {
  const incoming = conversations.filter(item => item.incomingRequest);
  $('dm-request-count').textContent = incoming.length ? `(${incoming.length})` : '';
  const shown = conversations.filter(item => tab === 'requests' ? item.incomingRequest : !item.incomingRequest);
  $('dm-list').replaceChildren();
  for (const conversation of shown) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'dm-row';
    button.classList.toggle('active', selected?.id === conversation.id);
    button.append(avatar(conversation.other));
    const body = document.createElement('span'); body.className = 'dm-row-body';
    const name = document.createElement('strong'); name.textContent = conversation.other.username;
    const preview = document.createElement('small');
    const last = conversation.lastMessage;
    if (conversation.incomingRequest) preview.textContent = 'Solicitação de conversa';
    else if (conversation.outgoingRequest) preview.textContent = 'Aguardando resposta';
    else {
      if (last && last.senderId === currentUser?.id && !last.deletedAt) preview.append(tickElement(last), ' ');
      preview.append(readableType(last));
    }
    body.append(name, preview); button.append(body);
    if (conversation.unreadCount) { const badge = document.createElement('span'); badge.className = 'dm-badge'; badge.textContent = conversation.unreadCount; button.append(badge); }
    button.addEventListener('click', () => openConversation(conversation));
    $('dm-list').append(button);
  }
  status(shown.length ? '' : tab === 'requests' ? 'Nenhuma solicitação.' : 'Nenhuma conversa aqui.', 'dm-list-status');
}

/* ---------- Mensagens ---------- */
async function assetUrl(id) {
  if (!mediaUrls.has(id)) mediaUrls.set(id, (async () => {
    const response = await fetch(`/api/direct/media/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) { mediaUrls.delete(id); throw new Error('Anexo indisponível.'); }
    return URL.createObjectURL(await response.blob());
  })());
  return mediaUrls.get(id);
}
function setReply(message) {
  replyTo = { id: message.id, content: message.content, type: message.type, deletedAt: null, sender: { username: message.sender.username } };
  $('dm-reply-label').textContent = `Respondendo a ${message.sender.username}: ${readableType(message).slice(0, 60)}`;
  $('dm-reply').classList.remove('hidden'); $('dm-input').focus();
}
function clearReply() { replyTo = null; $('dm-reply').classList.add('hidden'); }

function openImageViewer(img) {
  if (!img.src || document.querySelector('.image-viewer')) return;
  const viewer = document.createElement('div'); viewer.className = 'image-viewer';
  viewer.setAttribute('role', 'dialog'); viewer.setAttribute('aria-modal', 'true'); viewer.setAttribute('aria-label', 'Imagem ampliada'); viewer.tabIndex = -1;
  const full = document.createElement('img'); full.src = img.src; full.alt = img.alt;
  const closeButton = document.createElement('button'); closeButton.type = 'button'; closeButton.className = 'image-viewer-close';
  closeButton.textContent = '✕'; closeButton.setAttribute('aria-label', 'Fechar imagem');
  viewer.append(full, closeButton);
  const onKey = event => { if (event.key === 'Escape') close(); };
  const close = () => { viewer.remove(); document.removeEventListener('keydown', onKey); img.focus({ preventScroll: true }); };
  viewer.addEventListener('click', close); document.addEventListener('keydown', onKey);
  document.body.append(viewer); viewer.focus();
}

function buildMessage(message) {
  const element = document.createElement('article'); element.className = 'dm-message'; element.dataset.id = keyOf(message);
  if (message.clientKey) element.dataset.key = message.clientKey;
  if (message.createdAt) element.dataset.createdAt = message.createdAt;
  const mine = message.senderId === currentUser.id; element.classList.toggle('mine', mine);
  element.classList.toggle('pending', Boolean(message.pending)); element.classList.toggle('failed', Boolean(message.failed));
  // Mesmo formato das mensagens da sala: avatar, nome, horário e o botão ⋯ que abre o menu.
  const meta = document.createElement('div'); meta.className = 'dm-message-meta';
  const face = document.createElement('span'); face.className = 'dm-msg-avatar';
  if (message.sender.avatar) { const image = document.createElement('img'); image.src = message.sender.avatar; image.alt = ''; face.append(image); }
  else face.textContent = (message.sender.username || '?').slice(0, 1).toUpperCase();
  const frame = mine ? currentUser.frame : selected?.other?.frame;
  const name = document.createElement('a'); name.className = 'dm-msg-name'; name.textContent = message.sender.username;
  name.href = `/perfil.html?id=${encodeURIComponent(message.senderId)}`;
  const date = document.createElement('time'); date.className = 'dm-msg-time'; date.textContent = time(message.createdAt);
  if (message.createdAt) date.title = new Date(message.createdAt).toLocaleString('pt-BR');
  meta.append(frame && window.PurpFrames ? window.PurpFrames.frameAvatar(face, frame) : face, name, date);
  if (!message.deletedAt) meta.append(messageFlags({ edited: Boolean(message.editedAt), forwarded: message.forwarded }));
  if (message.expiresAt && !message.deletedAt) {
    const timer = document.createElement('span'); timer.className = 'pt-flag'; timer.textContent = '⏱';
    timer.title = `Some em ${new Date(message.expiresAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}`;
    meta.append(timer);
  }
  const menuButton = !message.deletedAt && !message.pending && !message.failed ? document.createElement('button') : null;
  if (menuButton) { menuButton.type = 'button'; menuButton.className = 'dm-menu-button'; menuButton.textContent = '⋯';
    menuButton.setAttribute('aria-label', 'Ações da mensagem'); menuButton.setAttribute('aria-haspopup', 'menu'); meta.append(menuButton); }
  if (mine && !message.deletedAt) meta.append(tickElement(message));
  element.append(meta);
  if (message.replyTo) { const quote = document.createElement('button'); quote.type = 'button'; quote.className = 'dm-quote';
    const who = document.createElement('strong'); who.textContent = message.replyTo.sender?.username || 'Mensagem anterior';
    const preview = document.createElement('span'); preview.textContent = message.replyTo.deletedAt ? 'Mensagem excluída' : message.replyTo.content || readableType(message.replyTo);
    quote.append(who, preview);
    if (message.replyTo.id) quote.addEventListener('click', () => {
      const target = $('dm-messages').querySelector(`[data-id="${CSS.escape(message.replyTo.id)}"]`);
      target?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      target?.classList.add('highlight-original'); setTimeout(() => target?.classList.remove('highlight-original'), 2200);
    });
    element.append(quote); }
  if (message.deletedAt) { const deleted = document.createElement('i'); deleted.textContent = 'Mensagem excluída'; element.append(deleted); }
  else if (message.type === 'TEXT') { const text = document.createElement('p'); text.className = 'dm-text'; text.textContent = message.content; element.append(text); }
  else if (message.viewOnce) element.append(viewOnceElement(message, mine));
  else {
    const file = message.type === 'AUDIO' ? document.createElement('audio') : document.createElement('img');
    if (message.type === 'AUDIO') file.controls = true;
    else file.alt = message.type === 'STICKER' ? 'Figurinha' : 'Imagem enviada';
    if (message.localUrl) file.src = message.localUrl;
    else if (message.mediaId) assetUrl(message.mediaId).then(url => { file.src = url; }).catch(() => { file.replaceWith(document.createTextNode('Anexo indisponível')); });
    if (message.type === 'IMAGE') {
      // Igual ao chat da sala: tocar na imagem abre em tela cheia.
      file.classList.add('dm-zoomable'); file.tabIndex = 0; file.setAttribute('role', 'button');
      file.setAttribute('aria-label', 'Abrir imagem em tela cheia');
      file.addEventListener('click', () => openImageViewer(file));
      file.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openImageViewer(file); } });
    }
    element.append(file);
    if (message.uploading) { const bar = document.createElement('div'); bar.className = 'dm-progress';
      const fill = document.createElement('span'); fill.style.width = `${Math.round((message.progress || 0) * 100)}%`; bar.append(fill); element.append(bar); }
  }
  if (message.failed) {
    const retryButton = document.createElement('button'); retryButton.type = 'button'; retryButton.className = 'dm-retry';
    retryButton.textContent = 'Não enviada • Tentar de novo'; retryButton.addEventListener('click', () => retry(message.clientKey));
    const discard = document.createElement('button'); discard.type = 'button'; discard.className = 'dm-retry'; discard.textContent = 'Descartar';
    discard.addEventListener('click', () => { messages.delete(keyOf(message)); element.remove(); });
    element.append(retryButton, discard);
  }
  if (message.reactions?.length && !message.deletedAt) {
    const group = document.createElement('div'); group.className = 'dm-reactions';
    const counts = new Map();
    for (const item of message.reactions) counts.set(item.emoji, (counts.get(item.emoji) || 0) + 1);
    const ownEmoji = message.reactions.find(item => item.userId === currentUser.id)?.emoji;
    for (const [emoji, count] of counts) {
      const chip = document.createElement('button'); chip.type = 'button'; chip.textContent = `${emoji} ${count}`;
      chip.classList.toggle('active', emoji === ownEmoji);
      chip.setAttribute('aria-label', emoji === ownEmoji ? `Remover sua reação ${emoji}` : `Reagir com ${emoji}`);
      chip.addEventListener('click', () => reactTo(message, emoji === ownEmoji ? null : emoji));
      group.append(chip);
    }
    element.append(group);
  }
  if (menuButton) bindMessageMenu(element, menuButton, options => openMessageMenu(element, messages.get(keyOf(message)) || message, options));
  let touchX = null;
  element.addEventListener('touchstart', event => { touchX = event.touches[0]?.clientX; }, { passive: true });
  element.addEventListener('touchend', event => { if (touchX !== null && event.changedTouches[0].clientX - touchX > 65 && !message.deletedAt && !message.pending && !message.failed) setReply(message); touchX = null; });
  return element;
}
async function reactTo(message, emoji) {
  try { await request(`/messages/${message.id}/reaction`, { method: 'PUT', body: JSON.stringify({ emoji }) }); }
  catch (error) { status(error.message); }
}
// Mesmo menu da sala: reações em cima, ações no meio e apagar em vermelho.
function openMessageMenu(element, message, { anchor, point } = {}) {
  const mine = message.senderId === currentUser.id;
  const items = [{ icon: 'reply', label: 'Responder', run: () => setReply(message) }];
  if (message.type === 'TEXT') items.push({ icon: 'copy', label: 'Copiar texto', run: () => navigator.clipboard.writeText(message.content).catch(() => {}) });
  if (canEdit(message, mine)) items.push({ icon: 'edit', label: 'Editar', run: () => inlineEdit(element.querySelector('.dm-text'), message.content, 2000, async text => {
    await request(`/messages/${message.id}`, { method: 'PATCH', body: JSON.stringify({ content: text }) });
  }) });
  if (message.type === 'TEXT') items.push({ icon: 'forward', label: 'Encaminhar', run: () => openForward({ kind: 'direct', id: message.id }, message.content) });
  if (mine) items.push('separator', { icon: 'trash', label: 'Apagar para os dois', danger: true, run: async () => {
    if (!confirm('Apagar esta mensagem para os dois?')) return;
    try { await request(`/messages/${message.id}`, { method: 'DELETE' }); } catch (error) { status(error.message); }
  } });
  const current = message.reactions?.find(item => item.userId === currentUser.id)?.emoji || null;
  openActionMenu({ owner: element, anchor, point, scrollParent: $('dm-messages'), items,
    reactions: { current, pick: emoji => reactTo(message, emoji) } });
}
// Foto de visualização única: quem recebe abre uma vez em tela cheia; depois fica só o aviso.
function viewOnceElement(message, mine) {
  const holder = document.createElement('div'); holder.className = 'dm-view-once';
  if (mine || message.pending || message.failed) {
    holder.textContent = `📷 Foto de visualização única${message.pending || message.failed ? '' : message.viewed || message.viewedAt ? ' · aberta' : ' · ainda não aberta'}`;
    return holder;
  }
  if (message.viewed || message.viewedAt) { holder.textContent = '📷 Foto aberta'; return holder; }
  const button = document.createElement('button'); button.type = 'button'; button.className = 'dm-view-once-open';
  button.textContent = '📷 Toque para ver a foto (abre só uma vez)';
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const response = await fetch(`/api/direct/messages/${encodeURIComponent(message.id)}/view`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) throw new Error((await response.json().catch(() => ({}))).message || 'Foto indisponível.');
      const url = URL.createObjectURL(await response.blob());
      message.viewedAt = new Date().toISOString(); message.viewed = true;
      const viewer = document.createElement('div'); viewer.className = 'dm-view-once-viewer'; viewer.setAttribute('role', 'dialog'); viewer.setAttribute('aria-label', 'Foto de visualização única');
      const image = document.createElement('img'); image.src = url; image.alt = 'Foto de visualização única';
      const hint = document.createElement('p'); hint.textContent = 'Toque para fechar. Esta foto não poderá ser aberta de novo.';
      viewer.append(image, hint); document.body.append(viewer);
      const close = () => { viewer.remove(); URL.revokeObjectURL(url); redraw(message); document.removeEventListener('keydown', onKey); };
      const onKey = event => { if (event.key === 'Escape') close(); };
      viewer.addEventListener('click', close); document.addEventListener('keydown', onKey);
    } catch (error) { status(error.message); button.disabled = false; }
  });
  holder.append(button);
  return holder;
}

const box = () => $('dm-messages');
watchDaySeparators(box(), '.dm-message');
const elementFor = key => box().querySelector(`[data-id="${CSS.escape(key)}"]`);
const nearBottom = () => box().scrollHeight - box().scrollTop - box().clientHeight < 120;
const toBottom = () => { box().scrollTop = box().scrollHeight; };

function redraw(message) {
  const element = elementFor(keyOf(message));
  if (element) element.replaceWith(buildMessage(message));
}
// Mensagens confirmadas ficam antes das que ainda estão sendo enviadas.
function appendMessage(message) {
  messages.set(keyOf(message), message);
  const element = buildMessage(message);
  const firstPending = message.pending || message.failed ? null : box().querySelector('.dm-message.pending, .dm-message.failed');
  if (firstPending) box().insertBefore(element, firstPending); else box().append(element);
}
// Recebe uma mensagem do servidor (resposta do envio ou evento em tempo real) sem duplicar.
function upsertMessage(message) {
  const temp = message.clientKey ? messages.get(`tmp-${message.clientKey}`) : null;
  const tempElement = temp && elementFor(`tmp-${message.clientKey}`);
  const known = messages.get(message.id);
  const merged = { ...known, ...message, pending: false, failed: false, uploading: false };
  if (temp?.localUrl && message.mediaId) { mediaUrls.set(message.mediaId, Promise.resolve(temp.localUrl)); }
  if (temp) messages.delete(`tmp-${message.clientKey}`);
  messages.set(message.id, merged);
  const existing = elementFor(message.id);
  if (existing) { existing.replaceWith(buildMessage(merged)); tempElement?.remove(); }
  else if (tempElement) tempElement.replaceWith(buildMessage(merged));
  else { const stick = nearBottom(); appendMessage(merged); if (stick || merged.senderId === currentUser.id) toBottom(); }
}

async function loadMessages(reset = false) {
  if (!selected) return;
  const id = selected.id;
  try {
    const keep = reset ? [...messages.values()].filter(item => item.pending || item.failed) : [];
    const query = new URLSearchParams({ ...(!reset && before ? { before } : {}), ...(currentSearch ? { search: currentSearch } : {}), ...currentSearchFilters,
      ...(!reset || !viewing() ? { read: '0' } : {}) });
    const data = await request(`/conversations/${id}/messages?${query}`);
    if (selected?.id !== id) return;
    if (reset) {
      messages.clear(); box().replaceChildren();
      for (const message of data.messages) appendMessage(message);
      for (const message of keep) if (message.conversationId === id) appendMessage(message);
      toBottom();
      if (viewing()) { const conversation = conversations.find(item => item.id === id); if (conversation) conversation.unreadCount = 0; renderList(); }
    } else {
      const height = box().scrollHeight;
      for (const message of [...data.messages].reverse()) {
        if (messages.has(message.id)) continue;
        messages.set(message.id, message); box().prepend(buildMessage(message));
      }
      box().scrollTop += box().scrollHeight - height;
    }
    before = data.messages[0]?.id || before;
    hasOlder = data.hasMore;
    $('dm-more-messages').classList.toggle('hidden', !data.hasMore);
  } catch (error) { status(error.message); }
}
async function loadOlder() {
  if (!hasOlder || loadingOlder || !selected) return;
  loadingOlder = true;
  try { await loadMessages(); } finally { loadingOlder = false; }
}

let readTimer = null;
function markRead() {
  if (!selected || !viewing() || selected.incomingRequest) return;
  clearTimeout(readTimer);
  const id = selected.id;
  readTimer = setTimeout(async () => {
    try { await request(`/conversations/${id}/read`, { method: 'POST' }); }
    catch { /* tentará de novo na próxima mensagem */ }
  }, 300);
}

/* ---------- Rascunhos ---------- */
const DRAFTS_KEY = 'purp-dm-drafts';
const drafts = new Map(Object.entries((() => { try { return JSON.parse(localStorage.getItem(DRAFTS_KEY)) || {}; } catch { return {}; } })()));
function saveDraft() {
  if (!selected) return;
  const value = $('dm-input').value;
  if (value.trim()) drafts.set(selected.id, value); else drafts.delete(selected.id);
  try { localStorage.setItem(DRAFTS_KEY, JSON.stringify(Object.fromEntries(drafts))); } catch { /* armazenamento cheio */ }
}
function autoGrow() { const input = $('dm-input'); input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 140)}px`; }

function renderHeader() {
  if (!selected) return;
  $('dm-person-status').textContent = presenceText(selected.other);
}
async function openConversation(conversation) {
  if (selected) saveDraft();
  selected = conversation; currentSearch = ''; currentSearchFilters = {}; before = null; hasOlder = false;
  $('dm-message-search').classList.add('hidden');
  $('dm-message-search').reset(); shell.classList.add('chat-open'); clearReply();
  $('dm-empty').classList.add('hidden'); $('dm-conversation').classList.remove('hidden');
  $('dm-person').textContent = conversation.other.username;
  $('dm-person').href = `/perfil.html?id=${encodeURIComponent(conversation.other.id)}`;
  $('dm-typing').textContent = '';
  renderHeader();
  $('dm-request-actions').classList.toggle('hidden', !conversation.incomingRequest);
  $('dm-compose').classList.toggle('hidden', conversation.incomingRequest || conversation.status === 'DECLINED');
  $('dm-options').classList.add('hidden'); $('dm-more').setAttribute('aria-expanded', 'false');
  for (const [key, labels] of Object.entries({ muted: ['Silenciar', 'Ativar som'], pinned: ['Fixar', 'Desafixar'], archived: ['Arquivar', 'Desarquivar'] })) {
    document.querySelector(`[data-setting="${key}"]`).textContent = labels[Number(Boolean(conversation.settings[key]))];
  }
  $('dm-input').value = drafts.get(conversation.id) || ''; autoGrow();
  setViewOnce(false); renderDisappearing();
  messages.clear(); box().replaceChildren();
  renderList();
  status(''); await directMedia.open(conversation); await loadMessages(true);
}

/* ---------- Envio ---------- */
function makeTemp(fields) {
  return { clientKey: newKey(), conversationId: selected.id, senderId: currentUser.id,
    sender: { id: currentUser.id, username: currentUser.username, avatar: currentUser.avatar },
    type: 'TEXT', content: '', mediaId: null, replyToId: replyTo?.id || null, replyTo,
    createdAt: new Date().toISOString(), reactions: [], pending: true, ...fields };
}
function pushTemp(temp) {
  appendMessage(temp); toBottom(); clearReply();
  const conversation = conversations.find(item => item.id === temp.conversationId);
  if (conversation) { conversation.lastMessage = temp; renderList(); }
}
async function deliver(temp) {
  try {
    if (temp.file && !temp.mediaId) {
      const form = new FormData(); form.append('type', temp.type); form.append('file', temp.file, temp.fileName || 'arquivo');
      const { asset } = await uploadWithProgress(`/conversations/${temp.conversationId}/media`, form, progress => {
        temp.progress = progress;
        const fill = elementFor(keyOf(temp))?.querySelector('.dm-progress > span');
        if (fill) fill.style.width = `${Math.round(progress * 100)}%`;
      });
      temp.mediaId = asset.id;
    }
    const { message } = await request(`/conversations/${temp.conversationId}/messages`, { method: 'POST', body: JSON.stringify({
      type: temp.type, content: temp.content, mediaId: temp.mediaId, replyToId: temp.replyToId, clientKey: temp.clientKey,
      ...(temp.viewOnce ? { viewOnce: true } : {}) }) });
    if (selected?.id === temp.conversationId) upsertMessage({ ...message, clientKey: temp.clientKey });
    scheduleList();
  } catch (error) {
    // Sem conexão: a mensagem volta a ser enviada sozinha quando o chat reconectar.
    Object.assign(temp, { pending: false, failed: true, uploading: false,
      offline: !navigator.onLine || error instanceof TypeError || /conexão|indisponível/i.test(error.message) });
    if (selected?.id === temp.conversationId) { redraw(temp); status(error.message); }
  }
}
function send(fields) {
  if (!selected) return;
  const temp = makeTemp(fields);
  pushTemp(temp);
  return deliver(temp);
}
function retry(clientKey) {
  const temp = messages.get(`tmp-${clientKey}`);
  if (!temp?.failed) return;
  Object.assign(temp, { failed: false, pending: true, uploading: Boolean(temp.file && !temp.mediaId), progress: 0, offline: false });
  redraw(temp); status('');
  deliver(temp);
}
function sendText() {
  const input = $('dm-input'); const content = input.value.trim();
  if (!selected || !content) return;
  if (content.length > 2000) { status('A mensagem pode ter no máximo 2000 caracteres.'); return; }
  input.value = ''; autoGrow(); drafts.delete(selected.id); saveDraft(); stopTyping();
  send({ type: 'TEXT', content });
}
function sendFile(file, type) {
  if (!selected || !file) return;
  if (type === 'IMAGE' && !IMAGE_TYPES.includes(file.type)) { status('Envie imagens PNG, JPEG ou WEBP.'); return; }
  if (type === 'IMAGE' && file.size > MAX_IMAGE_BYTES) { status('A imagem é grande demais.'); return; }
  const viewOnce = type === 'IMAGE' && viewOnceArmed;
  if (viewOnce) setViewOnce(false);
  send({ type, file, fileName: file.name || (type === 'AUDIO' ? 'audio.webm' : 'imagem.png'),
    localUrl: URL.createObjectURL(file), uploading: true, progress: 0, viewOnce });
}
// Fotos do celular costumam passar de 5 MB ou vir em HEIC: são reduzidas e convertidas antes do envio.
async function sendFiles(files) {
  if (files.some(file => file.type && !file.type.startsWith('image/'))) status('Só é possível enviar imagens aqui.');
  for (const original of files.filter(file => file.type.startsWith('image/') || !file.type)) {
    try { sendFile(await preparePhoto(original), 'IMAGE'); } catch (error) { status(error.message); }
  }
}

/* ---------- Visualização única e mensagens temporárias ---------- */
let viewOnceArmed = false;
function setViewOnce(active) {
  viewOnceArmed = active;
  $('dm-view-once').setAttribute('aria-pressed', String(active));
  $('dm-view-once').classList.toggle('active', active);
  status(active ? 'A próxima foto será de visualização única.' : '');
}
const DISAPPEARING_LABEL = { 0: '', 3600: '1 hora', 86400: '24 horas', 604800: '7 dias' };
function renderDisappearing() {
  const seconds = selected?.disappearingSeconds || 0;
  $('dm-disappearing').value = String(seconds);
  $('dm-disappearing-note').classList.toggle('hidden', !seconds);
  $('dm-disappearing-note').textContent = seconds ? `⏱ Mensagens temporárias ligadas: novas mensagens somem depois de ${DISAPPEARING_LABEL[seconds]}.` : '';
}

/* ---------- Digitação ---------- */
let typingActive = false;
let lastTypingEmit = 0;
function stopTyping() {
  clearTimeout(typingTimer);
  if (typingActive && selected) socket.emit('direct-typing', { conversationId: selected.id, typing: false });
  typingActive = false;
}
function showTyping(text) {
  $('dm-typing').textContent = text;
  clearTimeout(typingClearTimer);
  if (text) typingClearTimer = setTimeout(() => { $('dm-typing').textContent = ''; }, 6000);
}

/* ---------- Preferências e ações ---------- */
async function loadSettings() {
  try {
    $('dm-sound').checked = soundOn();
    const { settings } = await request('/settings');
    $('dm-privacy').value = settings.directPrivacy; $('dm-presence').value = settings.presenceStatus; $('dm-status-text').value = settings.statusText || '';
    const { users } = await request('/blocks'); $('dm-blocks').replaceChildren();
    for (const user of users) { const row = document.createElement('div'); const name = document.createElement('span'); name.textContent = user.username;
      const button = document.createElement('button'); button.type = 'button'; button.textContent = 'Desbloquear';
      button.addEventListener('click', async () => { try { await request(`/blocks/${user.id}`, { method: 'DELETE' }); loadSettings(); } catch (error) { status(error.message, 'dm-settings-status'); } });
      row.append(name, button); $('dm-blocks').append(row); }
  } catch (error) { status(error.message, 'dm-settings-status'); }
}

document.querySelectorAll('[data-tab]').forEach(button => button.addEventListener('click', () => {
  tab = button.dataset.tab; document.querySelectorAll('[data-tab]').forEach(item => item.classList.toggle('active', item === button)); loadConversations();
}));
$('dm-list-more').addEventListener('click', () => loadConversations(true));
$('dm-search').addEventListener('input', () => { clearTimeout($('dm-search').timer); $('dm-search').timer = setTimeout(loadConversations, 250); });
$('dm-back').addEventListener('click', () => { saveDraft(); stopTyping(); shell.classList.remove('chat-open'); void directMedia.leave(); });
$('dm-more').addEventListener('click', () => { const open = $('dm-options').classList.toggle('hidden') === false; $('dm-more').setAttribute('aria-expanded', String(open)); });
$('dm-more-messages').addEventListener('click', loadOlder);
box().addEventListener('scroll', () => { if (box().scrollTop < 80) loadOlder(); }, { passive: true });
$('dm-search-messages').addEventListener('click', () => {
  if (!selected) return;
  $('dm-options').classList.add('hidden'); $('dm-more').setAttribute('aria-expanded', 'false');
  const open = $('dm-message-search').classList.toggle('hidden') === false;
  if (open) $('dm-message-search-text').focus();
});
$('dm-message-search').addEventListener('submit', async event => {
  event.preventDefault(); currentSearch = $('dm-message-search-text').value.trim().slice(0, 100);
  currentSearchFilters = {};
  for (const [key, id] of [['author', 'dm-message-search-author'], ['type', 'dm-message-search-type']])
    if ($(id).value) currentSearchFilters[key] = $(id).value;
  for (const [key, id, suffix] of [['from', 'dm-message-search-from', 'T00:00:00'], ['to', 'dm-message-search-to', 'T23:59:59.999']])
    if ($(id).value) currentSearchFilters[key] = new Date(`${$(id).value}${suffix}`).toISOString();
  before = null; await loadMessages(true); status('Resultados da busca nesta conversa.');
});
$('dm-message-search-clear').addEventListener('click', async () => {
  $('dm-message-search').reset(); currentSearch = ''; currentSearchFilters = {};
  before = null; await loadMessages(true); status('Histórico completo.');
});
$('dm-reply-cancel').addEventListener('click', clearReply);
$('dm-compose').addEventListener('submit', event => { event.preventDefault(); sendText(); if (!isMobile()) $('dm-input').focus(); });
$('dm-input').addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !isMobile()) { event.preventDefault(); sendText(); }
});
$('dm-input').addEventListener('input', () => {
  if (!selected) return;
  autoGrow(); saveDraft();
  if (!$('dm-input').value.trim()) { stopTyping(); return; }
  // Renova o aviso a cada 3 s; quem recebe apaga sozinho após 6 s sem sinal.
  if (!typingActive || Date.now() - lastTypingEmit > 3000) {
    socket.emit('direct-typing', { conversationId: selected.id, typing: true }); typingActive = true; lastTypingEmit = Date.now();
  }
  clearTimeout(typingTimer); typingTimer = setTimeout(stopTyping, 2500);
});
$('dm-input').addEventListener('paste', event => {
  const files = [...(event.clipboardData?.files || [])];
  if (files.length) { event.preventDefault(); sendFiles(files); }
});
let dragDepth = 0;
const hasFiles = event => [...(event.dataTransfer?.types || [])].includes('Files');
$('dm-conversation').addEventListener('dragenter', event => { if (!hasFiles(event) || $('dm-compose').classList.contains('hidden')) return; dragDepth += 1; $('dm-drop').classList.remove('hidden'); });
$('dm-conversation').addEventListener('dragleave', () => { dragDepth -= 1; if (dragDepth <= 0) { dragDepth = 0; $('dm-drop').classList.add('hidden'); } });
$('dm-conversation').addEventListener('dragover', event => { if (hasFiles(event)) event.preventDefault(); });
$('dm-conversation').addEventListener('drop', event => {
  if (!hasFiles(event)) return;
  event.preventDefault(); dragDepth = 0; $('dm-drop').classList.add('hidden');
  if (!$('dm-compose').classList.contains('hidden')) sendFiles([...event.dataTransfer.files]);
});
$('dm-image').addEventListener('change', event => { sendFiles([...event.target.files]); event.target.value = ''; });
$('dm-record').addEventListener('click', async () => {
  if (recorder) { recorder.stop(); return; }
  try { const stream = await navigator.mediaDevices.getUserMedia({ audio: true }); recordedChunks = [];
    recorder = new MediaRecorder(stream); recorder.addEventListener('dataavailable', event => { if (event.data.size) recordedChunks.push(event.data); });
    recorder.addEventListener('stop', () => { stream.getTracks().forEach(track => track.stop()); const blob = new Blob(recordedChunks, { type: recorder.mimeType }); recorder = null;
      $('dm-record').textContent = '🎙'; sendFile(blob, 'AUDIO'); });
    recorder.start(); $('dm-record').textContent = '■'; setTimeout(() => { if (recorder?.state === 'recording') recorder.stop(); }, 120000);
    if (selected) socket.emit('direct-typing', { conversationId: selected.id, typing: true, activity: 'recording' });
    recorder.addEventListener('stop', () => { if (selected) socket.emit('direct-typing', { conversationId: selected.id, typing: false, activity: 'recording' }); });
  } catch (error) { status(error.message); }
});
$('dm-sticker-open').addEventListener('click', async () => {
  $('dm-stickers').showModal(); $('dm-sticker-grid').replaceChildren();
  try { const response = await fetch('/api/chat/stickers?page=1', { headers: { Authorization: `Bearer ${token}` } });
    const data = await response.json(); if (!response.ok) throw new Error(data.message);
    for (const sticker of data.stickers) { const button = document.createElement('button'); button.type = 'button'; button.title = sticker.name;
      const image = document.createElement('img'); image.alt = sticker.name;
      fetch(`/api/chat/media/${encodeURIComponent(sticker.assetId)}`, { headers: { Authorization: `Bearer ${token}` } })
        .then(result => result.blob()).then(blob => { image.src = URL.createObjectURL(blob); }).catch(() => {}); button.append(image);
      button.addEventListener('click', () => { $('dm-stickers').close(); send({ type: 'STICKER', mediaId: sticker.assetId, localUrl: image.src || null }); });
      $('dm-sticker-grid').append(button); }
    if (!data.stickers.length) status('Nenhuma figurinha na sua biblioteca.', 'dm-sticker-status');
  } catch (error) { status(error.message, 'dm-sticker-status'); }
});
$('dm-settings-open').addEventListener('click', () => { $('dm-settings').showModal(); loadSettings(); });
document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => $(button.dataset.close).close()));
$('dm-sound').addEventListener('change', () => { setSound($('dm-sound').checked); if ($('dm-sound').checked) playSound(true); });
$('dm-sound-test').addEventListener('click', () => playSound(true));
$('dm-settings-save').addEventListener('click', async () => { try { await request('/settings', { method: 'PATCH', body: JSON.stringify({ directPrivacy: $('dm-privacy').value,
  presenceStatus: $('dm-presence').value, statusText: $('dm-status-text').value }) }); status('Preferências salvas.', 'dm-settings-status'); } catch (error) { status(error.message, 'dm-settings-status'); } });
document.querySelectorAll('[data-setting]').forEach(button => button.addEventListener('click', async () => {
  if (!selected) return; const key = button.dataset.setting; try { const result = await request(`/conversations/${selected.id}/settings`, { method: 'PATCH',
    body: JSON.stringify({ [key]: !selected.settings[key] }) }); selected.settings = result.settings; status('Preferência atualizada.'); loadConversations(); }
  catch (error) { status(error.message); }
}));
async function blockSelected() { if (!selected || !confirm(`Bloquear ${selected.other.username}?`)) return;
  try { await request(`/blocks/${selected.other.id}`, { method: 'PUT' }); void directMedia.leave(); shell.classList.remove('chat-open'); selected = null; loadConversations(); status('Usuário bloqueado.', 'dm-list-status'); }
  catch (error) { status(error.message); } }
$('dm-block').addEventListener('click', blockSelected); $('dm-request-block').addEventListener('click', blockSelected);
for (const [id, action] of [['dm-accept', 'accept'], ['dm-decline', 'decline']]) $(id).addEventListener('click', async () => {
  try { await request(`/conversations/${selected.id}/request`, { method: 'PATCH', body: JSON.stringify({ action }) });
    if (action === 'decline') { void directMedia.leave(); shell.classList.remove('chat-open'); selected = null; }
    else { selected.incomingRequest = false; selected.status = 'ACTIVE'; openConversation(selected); }
    loadConversations(); } catch (error) { status(error.message); }
});
$('dm-request-report').addEventListener('click', () => $('dm-report').showModal());
$('dm-report-open').addEventListener('click', () => $('dm-report').showModal());
$('dm-report-send').addEventListener('click', async () => {
  if (!selected) return;
  try { await request(`/conversations/${selected.id}/report`, { method: 'POST', body: JSON.stringify({
    reason: $('dm-report-reason').value, details: $('dm-report-details').value,
  }) }); $('dm-report').close(); status('Denúncia registrada. Obrigado por avisar.'); }
  catch (error) { status(error.message, 'dm-report-status'); }
});

/* ---------- Tempo real ---------- */
// Atualiza só o ✓ das minhas mensagens enviadas até "at", sem recarregar a conversa.
function applyReceipt(conversationId, field, at) {
  if (selected?.id !== conversationId) return;
  const limit = new Date(at);
  for (const message of messages.values()) {
    if (message.pending || message.failed || message.senderId !== currentUser.id || message[field]) continue;
    if (new Date(message.createdAt) > limit) continue;
    message[field] = at; if (field === 'readAt' && !message.deliveredAt) message.deliveredAt = at;
    const old = elementFor(message.id)?.querySelector('.dm-tick');
    if (old) old.replaceWith(tickElement(message));
  }
}
socket.on('connect', () => {
  $('dm-offline').classList.add('hidden');
  if (!connectedOnce) { connectedOnce = true; return; }
  // Reconectou: busca o que pode ter chegado enquanto estava sem conexão e reenvia o que ficou na fila.
  loadConversations();
  if (selected) loadMessages(true).then(() => {
    for (const message of [...messages.values()]) if (message.failed && message.offline && message.conversationId === selected?.id) retry(message.clientKey);
  });
});
socket.on('disconnect', () => $('dm-offline').classList.remove('hidden'));
socket.on('direct-updated', scheduleList);
socket.on('direct-message', message => {
  if (!currentUser) return;
  const mine = message.senderId === currentUser.id;
  const open = selected?.id === message.conversationId;
  if (open) { upsertMessage(message); if (!mine) { showTyping(''); markRead(); } }
  if (!mine) {
    const conversation = conversations.find(item => item.id === message.conversationId);
    const focused = viewing() && document.hasFocus();
    if (!conversation?.settings?.muted && !(open && focused)) playSound();
  }
  scheduleList();
});
socket.on('direct-deleted', payload => {
  const message = messages.get(payload.id);
  if (selected?.id === payload.conversationId && message) { Object.assign(message, { deletedAt: new Date().toISOString(), content: '', mediaId: null }); redraw(message); }
  scheduleList();
});
socket.on('direct-reactions', payload => {
  const message = messages.get(payload.id);
  if (selected?.id === payload.conversationId && message) { message.reactions = payload.reactions; redraw(message); }
});
socket.on('direct-read', payload => {
  if (payload.readerId === currentUser?.id) { scheduleList(); return; }
  applyReceipt(payload.conversationId, 'readAt', payload.readAt); scheduleList();
});
socket.on('direct-delivered', payload => {
  if (payload?.conversationId) applyReceipt(payload.conversationId, 'deliveredAt', payload.deliveredAt);
  scheduleList();
});
socket.on('direct-presence', payload => {
  for (const conversation of conversations) if (conversation.other.id === payload.userId) Object.assign(conversation.other, payload);
  if (selected?.other.id === payload.userId) { Object.assign(selected.other, payload); renderHeader(); }
  renderList();
});
socket.on('direct-typing', payload => {
  if (selected?.id !== payload.conversationId) return;
  if (!payload.typing) { showTyping(''); return; }
  showTyping(payload.activity === 'recording' ? `🎙 ${selected.other.username} está gravando áudio...` : `${selected.other.username} está digitando...`);
  // Gravações longas: renova o aviso enquanto não chegar o fim.
  if (payload.activity === 'recording') { clearTimeout(typingClearTimer); typingClearTimer = setTimeout(() => { $('dm-typing').textContent = ''; }, 5 * 60000); }
});
socket.on('direct-edited', payload => {
  const message = messages.get(payload.id);
  if (selected?.id === payload.conversationId && message) { Object.assign(message, { content: payload.content, editedAt: payload.editedAt }); redraw(message); }
  scheduleList();
});
socket.on('direct-viewed', payload => {
  const message = messages.get(payload.id);
  if (selected?.id === payload.conversationId && message) { Object.assign(message, { viewedAt: new Date().toISOString(), viewed: true }); redraw(message); }
});
socket.on('direct-disappearing', payload => {
  const conversation = conversations.find(item => item.id === payload.conversationId);
  if (conversation) conversation.disappearingSeconds = payload.seconds;
  if (selected?.id === payload.conversationId) {
    selected.disappearingSeconds = payload.seconds; renderDisappearing();
    status(payload.seconds ? `${payload.by} ligou as mensagens temporárias (${DISAPPEARING_LABEL[payload.seconds]}).` : `${payload.by} desligou as mensagens temporárias.`);
  }
});
$('dm-view-once').addEventListener('click', () => setViewOnce(!viewOnceArmed));
$('dm-disappearing').addEventListener('change', async () => {
  if (!selected) return;
  const seconds = Number($('dm-disappearing').value);
  try { await request(`/conversations/${selected.id}/disappearing`, { method: 'PATCH', body: JSON.stringify({ seconds }) }); }
  catch (error) { status(error.message); renderDisappearing(); }
});
$('dm-export').addEventListener('click', async () => {
  if (!selected) return;
  try {
    const response = await fetch(`/api/direct/conversations/${selected.id}/export`, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).message || 'Não foi possível exportar.');
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a'); link.href = url; link.download = `purp-conversa-${selected.other.username}.txt`;
    document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
    status('Conversa exportada.');
  } catch (error) { status(error.message); }
});
socket.on('account-deleted', () => { localStorage.removeItem('authToken'); location.replace('/login.html'); });
socket.on('connect_error', error => {
  if (error.data?.code === 'AUTH_INVALID') {
    localStorage.removeItem('authToken'); location.replace('/login.html'); return;
  }
  $('dm-offline').classList.remove('hidden');
});
document.addEventListener('visibilitychange', () => { if (viewing()) markRead(); else { saveDraft(); stopTyping(); } });
setInterval(() => { if (selected && !selected.other.online) renderHeader(); }, 60000);

try { const response = await fetch('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } }); const data = await response.json();
  if (!response.ok) throw new Error(data.message); currentUser = data.user;
  await loadConversations(); const params = new URLSearchParams(location.search);
  const conversationId = params.get('conversation');
  if (conversationId) {
    const result = await request(`/conversations/${encodeURIComponent(conversationId)}`);
    await openConversation(result.conversation);
    const messageId = params.get('message');
    if (messageId) elementFor(messageId)?.scrollIntoView({ block: 'center' });
  }
  const userId = params.get('user');
  if (userId) { const { conversation } = await request('/conversations', { method: 'POST', body: JSON.stringify({ userId }) });
    await loadConversations(); const found = conversations.find(item => item.id === conversation.id); if (found) openConversation(found); }
} catch (error) { status(error.message, 'dm-list-status'); }

function syncViewport() {
  const height = window.visualViewport?.height || window.innerHeight;
  document.documentElement.style.setProperty('--dm-viewport-height', `${height}px`);
  document.body.classList.toggle('keyboard-open', window.innerHeight - height > 140);
}
window.visualViewport?.addEventListener('resize', syncViewport);
window.addEventListener('resize', syncViewport);
syncViewport();
