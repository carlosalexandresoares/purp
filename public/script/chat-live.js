// Envio e recebimento em tempo real nas salas (geral e chats criados), no mesmo esquema
// das mensagens privadas: envio instantâneo com reenvio, leitura, digitação, rascunhos,
// imagens com progresso, som e aviso de conexão.
import state from './state.js';
import dom from './dom.js';
import { playSound, soundOn, setSound } from './chat-sound.js?v=1';
import { replyToId, clearReply, seedMediaUrl } from './chat-rich.js?v=14';
import { preparePhoto } from './photo-prep.js?v=1';

const $ = id => document.getElementById(id);
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ACK_TIMEOUT = 15000;
let render = () => {};
// Mensagens ainda não confirmadas, por clientKey.
const temps = new Map();
// Até quando cada participante leu a sala aberta.
let readState = { roomId: null, memberCount: 0, reads: new Map() };

const me = () => state.currentUser || {};
const isMine = data => data?.user?.id && data.user.id === me().id;
const newKey = () => crypto.randomUUID?.() || 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, char => {
  const random = crypto.getRandomValues(new Uint8Array(1))[0] % 16;
  return (char === 'x' ? random : (random & 0x3) | 0x8).toString(16);
});
const tempElement = key => dom.messages.querySelector(`.message[data-client-key="${CSS.escape(key)}"]`);
const visible = () => document.visibilityState === 'visible';

/* ---------- Confirmações ---------- */
// ✓ enviada • ✓✓ lida por alguém • ✓✓ azul lida por todos
function tickInfo(data) {
  if (data.pending) return { text: '🕓', cls: 'pending', label: 'Enviando' };
  if (data.failed) return { text: '!', cls: 'failed', label: 'Não enviada' };
  const created = new Date(data.createdAt).getTime();
  const current = readState.roomId === state.roomId;
  let readers = 0;
  if (current) for (const at of readState.reads.values()) if (at >= created) readers += 1;
  const total = current ? readState.memberCount : 0;
  if (total > 0 && readers >= total) return { text: '✓✓', cls: 'read-all', label: `Lida por todos (${total})` };
  if (readers > 0) return { text: '✓✓', cls: 'read-some', label: `Lida por ${readers} de ${total}` };
  return { text: '✓', cls: 'sent', label: total ? `Enviada • ninguém leu ainda (0 de ${total})` : 'Enviada' };
}
function applyTick(element, data) {
  let tick = element.querySelector('.message-tick');
  if (!tick) {
    tick = document.createElement('span'); tick.className = 'message-tick';
    element.querySelector('.message-header')?.append(tick);
  }
  const info = tickInfo(data);
  tick.textContent = info.text; tick.title = info.label; tick.setAttribute('aria-label', info.label);
  tick.className = `message-tick ${info.cls}`;
}
function updateTicks() {
  for (const element of dom.messages.querySelectorAll('.message.user[data-created-at]')) {
    if (element.classList.contains('pending') || element.classList.contains('failed')) continue;
    applyTick(element, { createdAt: element.dataset.createdAt });
  }
}

/* ---------- Renderização (chamada por addMessage) ---------- */
export function decorate(element, data, textElement) {
  element.dataset.createdAt = data.createdAt;
  if (data.clientKey) element.dataset.clientKey = data.clientKey;
  element.classList.toggle('pending', Boolean(data.pending));
  element.classList.toggle('failed', Boolean(data.failed));
  if (data.pending || data.failed) {
    if (data.type === 'IMAGE' && data.localUrl) {
      const image = document.createElement('img'); image.className = 'message-image'; image.src = data.localUrl; image.alt = 'Imagem enviada';
      textElement.replaceWith(image);
      if (data.uploading) {
        const bar = document.createElement('div'); bar.className = 'chat-progress';
        const fill = document.createElement('span'); fill.style.width = `${Math.round((data.progress || 0) * 100)}%`;
        bar.append(fill); element.append(bar);
      }
    }
    if (data.failed) {
      if (data.error) { const reason = document.createElement('small'); reason.className = 'message-fail-reason'; reason.textContent = data.error; element.append(reason); }
      const actions = document.createElement('div'); actions.className = 'message-retry';
      const retryButton = document.createElement('button'); retryButton.type = 'button'; retryButton.textContent = 'Não enviada • Tentar de novo';
      retryButton.addEventListener('click', () => retry(data.clientKey));
      const discard = document.createElement('button'); discard.type = 'button'; discard.textContent = 'Descartar';
      discard.addEventListener('click', () => { temps.delete(data.clientKey); element.remove(); });
      actions.append(retryButton, discard); element.append(actions);
    }
  }
  if (isMine(data)) applyTick(element, data);
}

// Substitui a versão pendente pela confirmada e mantém as pendentes no fim da lista.
export function place(element, data, prepend) {
  const previous = data.clientKey && tempElement(data.clientKey);
  if (previous) {
    previous.replaceWith(element);
    if (!data.pending && !data.failed) temps.delete(data.clientKey);
    return true;
  }
  if (prepend || data.pending || data.failed) return false;
  const firstPending = dom.messages.querySelector('.message.pending, .message.failed');
  if (!firstPending) return false;
  dom.messages.insertBefore(element, firstPending);
  return true;
}

// Mensagem já exibida chegou de novo (ex.: pelo histórico): descarta a cópia pendente.
export function forget(data) {
  if (!data?.clientKey) return;
  const previous = tempElement(data.clientKey);
  if (previous && previous.dataset.messageId !== data.id) previous.remove();
  temps.delete(data.clientKey);
}

/* ---------- Envio ---------- */
function makeTemp(fields) {
  const user = me();
  const key = newKey();
  return { id: `tmp-${key}`, clientKey: key, roomId: state.roomId, pending: true, type: 'TEXT', message: '',
    user: { id: user.id, username: user.username, avatar: user.avatar, level: user.level || 1, title: '' },
    createdAt: new Date().toISOString(), replyToId: replyToId(), reactions: [], mentions: [], ...fields };
}
function show(temp) { if (temp.roomId === state.roomId) render(temp); }
// Falhas de conexão voltam a ser enviadas sozinhas quando o chat reconectar.
const OFFLINE_ERRORS = new Set(['Sem resposta do servidor.', 'Sem conexão.']);
function fail(temp, message) {
  Object.assign(temp, { pending: false, failed: true, uploading: false, error: message || '', offline: OFFLINE_ERRORS.has(message) });
  show(temp);
  if (message) console.warn('Mensagem não enviada:', message);
}
// Se o servidor confirmou mas a mensagem não chegou pelo socket (reconexão), busca o histórico recente.
function confirmLater(temp) {
  setTimeout(async () => {
    if (!temps.has(temp.clientKey) || temp.roomId !== state.roomId || !tempElement(temp.clientKey)) return;
    try {
      const response = await fetch(`/api/chat/rooms/${encodeURIComponent(temp.roomId)}/messages`, { headers: { Authorization: `Bearer ${state.token}` } });
      if (!response.ok) return;
      const data = await response.json();
      if (temp.roomId === state.roomId) for (const message of data.messages) render(message);
    } catch { /* tenta de novo na próxima reconexão */ }
  }, 2500);
}
function emitWithAck(event, payload, temp) {
  state.socket.timeout(ACK_TIMEOUT).emit(event, payload, (error, result) => {
    if (error) return fail(temp, 'Sem resposta do servidor.');
    if (!result?.success) return fail(temp, result?.message);
    if (temp.type === 'IMAGE' && temp.localUrl && temp.mediaId) seedMediaUrl(temp.mediaId, temp.localUrl);
    confirmLater(temp);
  });
}
function deliverText(temp) {
  emitWithAck('chat-message', { roomId: temp.roomId, message: temp.message, clientKey: temp.clientKey, replyToId: temp.replyToId }, temp);
}
function uploadImage(temp) {
  return new Promise((resolve, reject) => {
    const form = new FormData(); form.append('roomId', temp.roomId); form.append('file', temp.file, temp.file.name || 'imagem.png');
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/chat/images');
    xhr.setRequestHeader('Authorization', `Bearer ${state.token}`);
    xhr.upload.addEventListener('progress', event => {
      if (!event.lengthComputable) return;
      temp.progress = event.loaded / event.total;
      const fill = tempElement(temp.clientKey)?.querySelector('.chat-progress > span');
      if (fill) fill.style.width = `${Math.round(temp.progress * 100)}%`;
    });
    xhr.addEventListener('load', () => {
      let data = {}; try { data = JSON.parse(xhr.responseText); } catch { /* resposta não JSON */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data); else reject(new Error(data.message || 'Não foi possível enviar a imagem.'));
    });
    xhr.addEventListener('error', () => reject(new Error('Sem conexão.')));
    xhr.send(form);
  });
}
async function deliverImage(temp) {
  try {
    if (!temp.mediaId) { temp.mediaId = (await uploadImage(temp)).id; temp.uploading = false; }
    emitWithAck('chat-media-message', { roomId: temp.roomId, type: 'IMAGE', mediaId: temp.mediaId, clientKey: temp.clientKey, replyToId: temp.replyToId }, temp);
  } catch (error) { fail(temp, error.message); }
}
function deliver(temp) { if (temp.type === 'IMAGE') void deliverImage(temp); else deliverText(temp); }

// Lista dos minijogos, mostrada só para quem pediu.
const HELP_TEXT = 'Minijogos: /dado [lados] · /moeda · /sortear a, b, c · /bola8 pergunta · /ppt pedra|papel|tesoura · /numero [mín] [máx]';
function localNote(text) {
  const note = document.createElement('div'); note.className = 'pt-local-note'; note.textContent = text;
  dom.messages.append(note); dom.messages.scrollTop = dom.messages.scrollHeight;
  setTimeout(() => note.remove(), 20000);
}

export function sendText(text) {
  if (!state.roomId) return;
  if (/^\/(ajuda|comandos)$/i.test(text.trim())) { localNote(HELP_TEXT); return; }
  const temp = makeTemp({ message: text });
  temps.set(temp.clientKey, temp); show(temp); clearReply();
  dom.messages.scrollTop = dom.messages.scrollHeight;
  drafts.delete(state.roomId); saveDrafts(); stopTyping();
  deliver(temp);
}
// Fotos do celular costumam passar de 5 MB ou vir em HEIC: são reduzidas e convertidas antes do envio.
async function sendImages(files) {
  if (!state.roomId || !files.length) return;
  const images = [];
  for (const original of files.filter(file => file.type.startsWith('image/') || !file.type)) {
    try { images.push(await preparePhoto(original)); } catch (error) { window.alert(error.message); }
  }
  if (files.some(file => file.type && !file.type.startsWith('image/'))) window.alert('Só é possível enviar imagens aqui.');
  for (const file of images) {
    if (!IMAGE_TYPES.includes(file.type) || file.size > MAX_IMAGE_BYTES) continue;
    const temp = makeTemp({ type: 'IMAGE', file, localUrl: URL.createObjectURL(file), uploading: true, progress: 0 });
    temps.set(temp.clientKey, temp); show(temp); clearReply();
    dom.messages.scrollTop = dom.messages.scrollHeight;
    deliver(temp);
  }
}
function retry(key) {
  const temp = temps.get(key);
  if (!temp?.failed) return;
  Object.assign(temp, { failed: false, pending: true, uploading: temp.type === 'IMAGE' && !temp.mediaId, progress: 0, error: '', offline: false });
  show(temp); deliver(temp);
}

/* ---------- Leitura ---------- */
let readTimer = null;
function markRead() {
  clearTimeout(readTimer);
  readTimer = setTimeout(() => {
    if (state.roomId && visible() && state.socket.connected) state.socket.emit('chat-read', { roomId: state.roomId });
  }, 800);
}

/* ---------- Digitação ---------- */
const typingUsers = new Map();
let typingActive = false; let lastTypingEmit = 0; let typingIdle = null;
function stopTyping() {
  clearTimeout(typingIdle);
  if (typingActive && state.roomId) state.socket.emit('chat-typing', { roomId: state.roomId, typing: false });
  typingActive = false;
}
function describe(names, singular, plural) {
  return names.length === 1 ? `${names[0]} está ${singular}…` : names.length === 2 ? `${names[0]} e ${names[1]} estão ${plural}…`
    : `${names.length} pessoas estão ${plural}…`;
}
function renderTyping() {
  const entries = [...typingUsers.values()];
  const recording = entries.filter(item => item.activity === 'recording').map(item => item.username);
  const typing = entries.filter(item => item.activity !== 'recording').map(item => item.username);
  $('chat-typing').textContent = [recording.length ? `🎙 ${describe(recording, 'gravando áudio', 'gravando áudio')}` : '',
    typing.length ? describe(typing, 'digitando', 'digitando') : ''].filter(Boolean).join(' · ');
}
function clearTyping(userId) { clearTimeout(typingUsers.get(userId)?.timer); typingUsers.delete(userId); renderTyping(); }

/* ---------- Rascunhos ---------- */
const DRAFTS_KEY = 'purp-room-drafts';
const drafts = new Map(Object.entries((() => { try { return JSON.parse(localStorage.getItem(DRAFTS_KEY)) || {}; } catch { return {}; } })()));
function saveDrafts() { try { localStorage.setItem(DRAFTS_KEY, JSON.stringify(Object.fromEntries(drafts))); } catch { /* armazenamento cheio */ } }
let draftRoom = null;

/* ---------- Histórico (entrada na sala ou reconexão) ---------- */
export function afterHistory(history) {
  const confirmed = new Set(history.map(item => item.clientKey).filter(Boolean));
  for (const [key, temp] of temps) {
    if (confirmed.has(key)) { temps.delete(key); continue; }
    show(temp);
  }
  if (draftRoom !== state.roomId) {
    typingUsers.clear(); renderTyping();
    dom.input.value = drafts.get(state.roomId) || '';
    draftRoom = state.roomId;
  }
  updateTicks(); markRead();
}

function renderSoundButtons() {
  const label = soundOn() ? '🔔 Som: ligado' : '🔕 Som: desligado';
  for (const element of document.querySelectorAll('#chat-sound-toggle, [data-room-action="chat-sound-toggle"]')) element.textContent = label;
}

export function initializeLiveChat(addMessage) {
  render = addMessage;
  dom.input.addEventListener('input', () => {
    if (!state.roomId) return;
    const value = dom.input.value;
    if (value.trim()) drafts.set(state.roomId, value); else drafts.delete(state.roomId);
    saveDrafts();
    if (!value.trim()) { stopTyping(); return; }
    if (!typingActive || Date.now() - lastTypingEmit > 3000) {
      state.socket.emit('chat-typing', { roomId: state.roomId, typing: true }); typingActive = true; lastTypingEmit = Date.now();
    }
    clearTimeout(typingIdle); typingIdle = setTimeout(stopTyping, 2500);
  });
  dom.input.addEventListener('paste', event => {
    const files = [...(event.clipboardData?.files || [])];
    if (files.length) { event.preventDefault(); sendImages(files); }
  });
  $('chat-image').addEventListener('change', event => { sendImages([...event.target.files]); event.target.value = ''; });
  $('chat-image-open').addEventListener('click', () => $('chat-image').click());
  let dragDepth = 0;
  const hasFiles = event => [...(event.dataTransfer?.types || [])].includes('Files');
  const area = dom.messages.parentElement;
  area.addEventListener('dragenter', event => { if (!hasFiles(event)) return; dragDepth += 1; dom.messages.classList.add('drop-active'); });
  area.addEventListener('dragleave', () => { dragDepth -= 1; if (dragDepth <= 0) { dragDepth = 0; dom.messages.classList.remove('drop-active'); } });
  area.addEventListener('dragover', event => { if (hasFiles(event)) event.preventDefault(); });
  area.addEventListener('drop', event => {
    if (!hasFiles(event)) return;
    event.preventDefault(); dragDepth = 0; dom.messages.classList.remove('drop-active');
    sendImages([...event.dataTransfer.files]);
  });
  $('chat-sound-toggle').addEventListener('click', () => { setSound(!soundOn()); renderSoundButtons(); if (soundOn()) playSound(true); });
  renderSoundButtons();

  state.socket.on('chat-message', data => {
    if (data?.roomId !== state.roomId || isMine(data)) return;
    clearTyping(data.user.id); markRead();
    if (!visible() || !document.hasFocus()) playSound();
  });
  state.socket.on('chat-typing', payload => {
    if (payload.roomId !== state.roomId || payload.userId === me().id) return;
    if (!payload.typing) { clearTyping(payload.userId); return; }
    clearTimeout(typingUsers.get(payload.userId)?.timer);
    // Gravações podem durar minutos; digitação some sozinha após 6 s sem sinal.
    const ttl = payload.activity === 'recording' ? 5 * 60000 : 6000;
    typingUsers.set(payload.userId, { username: payload.username, activity: payload.activity,
      timer: setTimeout(() => clearTyping(payload.userId), ttl) });
    renderTyping();
  });
  state.socket.on('chat-read-state', payload => {
    if (payload.roomId !== state.roomId) return;
    readState = { roomId: payload.roomId, memberCount: payload.memberCount,
      reads: new Map(payload.reads.map(item => [item.userId, new Date(item.readAt).getTime()])) };
    updateTicks();
  });
  state.socket.on('chat-read', payload => {
    if (payload.roomId !== state.roomId || readState.roomId !== payload.roomId) return;
    readState.reads.set(payload.userId, new Date(payload.readAt).getTime());
    updateTicks();
  });
  state.socket.on('room-members-count', payload => {
    if (payload.roomId === state.roomId && readState.roomId === payload.roomId) { readState.memberCount = Math.max(0, payload.membersCount - 1); updateTicks(); }
  });
  state.socket.on('connect', () => {
    $('chat-offline').classList.add('hidden');
    // Fila offline: reenvia o que falhou por falta de conexão.
    setTimeout(() => { for (const [key, temp] of temps) if (temp.offline && temp.roomId === state.roomId) retry(key); }, 1500);
  });
  state.socket.on('disconnect', () => $('chat-offline').classList.remove('hidden'));
  state.socket.on('connect_error', () => $('chat-offline').classList.remove('hidden'));
  document.addEventListener('visibilitychange', () => { if (visible()) markRead(); else stopTyping(); });
}
