// Ferramentas de mensagem usadas no chat das salas e no privado: encaminhar e editar no lugar.
const token = () => localStorage.getItem('authToken');

async function api(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { Authorization: `Bearer ${token()}`,
    ...(options.body ? { 'Content-Type': 'application/json' } : {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'Não foi possível concluir a ação.');
  return data;
}

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/* ---------- Encaminhar ---------- */
let dialog = null;
function ensureDialog() {
  if (dialog) return dialog;
  dialog = make('dialog', 'pt-forward-dialog');
  dialog.setAttribute('aria-labelledby', 'pt-forward-title');
  const head = make('div', 'pt-dialog-head');
  const title = make('h2', '', 'Encaminhar mensagem'); title.id = 'pt-forward-title';
  const close = make('button', 'pt-dialog-close', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Fechar');
  close.addEventListener('click', () => dialog.close());
  head.append(title, close);
  const preview = make('blockquote', 'pt-forward-preview');
  const search = make('input', 'pt-forward-search'); search.type = 'search'; search.placeholder = 'Buscar sala ou pessoa'; search.setAttribute('aria-label', 'Buscar destino');
  const list = make('div', 'pt-forward-list');
  const status = make('p', 'pt-forward-status'); status.setAttribute('role', 'status');
  const send = make('button', 'pt-forward-send', 'Encaminhar'); send.type = 'button';
  dialog.append(head, preview, search, list, status, send);
  document.body.append(dialog);
  search.addEventListener('input', () => {
    const query = search.value.trim().toLocaleLowerCase('pt-BR');
    for (const row of list.querySelectorAll('.pt-forward-row')) row.hidden = query && !row.dataset.name.includes(query);
  });
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  return dialog;
}

export async function openForward(source, text) {
  const box = ensureDialog();
  const [preview, search, list, status, send] = [box.querySelector('.pt-forward-preview'), box.querySelector('.pt-forward-search'),
    box.querySelector('.pt-forward-list'), box.querySelector('.pt-forward-status'), box.querySelector('.pt-forward-send')];
  preview.textContent = text.length > 160 ? `${text.slice(0, 160)}…` : text;
  search.value = ''; list.replaceChildren(make('p', 'pt-muted', 'Carregando destinos…')); status.textContent = '';
  send.disabled = true;
  box.showModal();
  let data;
  try { data = await api('/api/chat/forward-targets'); }
  catch (error) { list.replaceChildren(make('p', 'pt-muted', error.message)); return; }
  list.replaceChildren();
  const chosen = new Map();
  const row = (kind, id, label, icon) => {
    const item = make('label', 'pt-forward-row'); item.dataset.name = label.toLocaleLowerCase('pt-BR');
    const check = make('input'); check.type = 'checkbox';
    check.addEventListener('change', () => {
      if (check.checked && chosen.size >= 5) { check.checked = false; status.textContent = 'Escolha até 5 destinos.'; return; }
      if (check.checked) chosen.set(`${kind}:${id}`, { kind, id }); else chosen.delete(`${kind}:${id}`);
      send.disabled = !chosen.size; status.textContent = chosen.size ? `${chosen.size} selecionado(s)` : '';
    });
    item.append(check, make('span', 'pt-forward-icon', icon), make('span', '', label));
    return item;
  };
  if (data.conversations.length) list.append(make('h3', '', 'Conversas privadas'));
  for (const conversation of data.conversations) list.append(row('direct', conversation.id, conversation.other.username, '✉'));
  if (data.rooms.length) list.append(make('h3', '', 'Salas'));
  for (const room of data.rooms) list.append(row('room', room.id, room.name, room.isPrivate ? '🔒' : '#'));
  if (!data.conversations.length && !data.rooms.length) list.append(make('p', 'pt-muted', 'Nenhum destino disponível.'));
  send.onclick = async () => {
    send.disabled = true; status.textContent = 'Encaminhando…';
    try {
      const { results } = await api('/api/chat/forward', { method: 'POST', body: JSON.stringify({ source, targets: [...chosen.values()] }) });
      const failed = results.filter(item => !item.success);
      if (!failed.length) { status.textContent = 'Encaminhada!'; setTimeout(() => box.close(), 700); }
      else status.textContent = `Não foi possível em ${failed.length} destino(s): ${failed[0].message}`;
    } catch (error) { status.textContent = error.message; }
    finally { send.disabled = !chosen.size; }
  };
}

/* ---------- Editar no lugar ---------- */
// Troca o texto da mensagem por um campo de edição. onSave recebe o novo texto e deve lançar erro se falhar.
export function inlineEdit(textElement, initial, maxLength, onSave) {
  if (!textElement || textElement.parentElement?.querySelector('.pt-inline-edit')) return;
  const form = make('form', 'pt-inline-edit');
  const input = make('textarea'); input.value = initial; input.maxLength = maxLength; input.rows = Math.min(6, Math.max(1, Math.ceil(initial.length / 40)));
  input.setAttribute('aria-label', 'Editar mensagem');
  const actions = make('div', 'pt-inline-actions');
  const cancel = make('button', 'pt-secondary', 'Cancelar'); cancel.type = 'button';
  const save = make('button', '', 'Salvar'); save.type = 'submit';
  const status = make('small', 'pt-inline-status');
  actions.append(status, cancel, save); form.append(input, actions);
  textElement.hidden = true; textElement.after(form);
  input.focus(); input.setSelectionRange(input.value.length, input.value.length);
  const finish = () => { form.remove(); textElement.hidden = false; };
  cancel.addEventListener('click', finish);
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); finish(); }
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); form.requestSubmit(); }
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const value = input.value.trim();
    if (!value) { status.textContent = 'A mensagem não pode ficar vazia.'; return; }
    if (value === initial) { finish(); return; }
    save.disabled = true; status.textContent = 'Salvando…';
    try { await onSave(value); finish(); }
    catch (error) { status.textContent = error.message; save.disabled = false; }
  });
}

// Selos "editada" e "encaminhada" ao lado do horário.
export function messageFlags({ edited, forwarded }) {
  const fragment = document.createDocumentFragment();
  if (forwarded) fragment.append(make('span', 'pt-flag pt-flag-forwarded', '↪ Encaminhada'));
  if (edited) fragment.append(make('span', 'pt-flag pt-flag-edited', 'editada'));
  return fragment;
}

export const EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;
export const canEdit = (message, mine) => mine && !message.deleted && !message.deletedAt && !message.forwarded &&
  (message.type || 'TEXT') === 'TEXT' && Date.now() - new Date(message.createdAt).getTime() < EDIT_WINDOW_MS;
