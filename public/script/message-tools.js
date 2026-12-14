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

/* ---------- Menu de ações da mensagem ---------- */
// Usado na sala e no privado: reações em cima, ações com ícone no meio e as ações perigosas em vermelho no fim.
export const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🔥'];
const ICON_PATHS = {
  reply: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  forward: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5 5.5 5.5 0 0 0 9.5 20H13"/>',
  pin: '<path d="M12 17v5"/><path d="M9 10.8a2 2 0 0 1-1.1 1.8l-1.8.9A2 2 0 0 0 5 15.2V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.8a2 2 0 0 0-1.1-1.8l-1.8-.9A2 2 0 0 1 15 10.8V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
  save: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
  flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
};
const icon = name => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name] || ''}</svg>`;

let openMenu = null;
export function closeActionMenu({ restoreFocus = false } = {}) {
  if (!openMenu) return;
  const { menu, backdrop, anchor, cleanup } = openMenu;
  openMenu = null;
  cleanup(); menu.remove(); backdrop?.remove();
  if (restoreFocus) anchor?.focus?.();
}
export const actionMenuOwner = () => openMenu?.owner || null;

// items: { icon, label, run, danger } ou 'separator'. reactions: { current, pick(emoji|null) } ou null.
export function openActionMenu({ owner, anchor, point, reactions, items, scrollParent }) {
  closeActionMenu();
  const sheet = window.matchMedia('(max-width: 620px)').matches;
  const menu = make('div', `pt-action-menu${sheet ? ' pt-action-sheet' : ''}`);
  menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', 'Ações da mensagem');
  const backdrop = sheet ? make('div', 'pt-action-backdrop') : null;
  const done = run => () => { closeActionMenu(); run(); };
  if (reactions) {
    const row = make('div', 'pt-action-reactions');
    for (const emoji of REACTIONS) {
      const button = make('button', emoji === reactions.current ? 'active' : '', emoji); button.type = 'button';
      button.setAttribute('role', 'menuitem');
      button.setAttribute('aria-label', emoji === reactions.current ? `Remover reação ${emoji}` : `Reagir com ${emoji}`);
      button.addEventListener('click', done(() => reactions.pick(emoji === reactions.current ? null : emoji)));
      row.append(button);
    }
    menu.append(row);
    if (items.some(item => item !== 'separator')) menu.append(make('div', 'pt-action-separator'));
  }
  const clean = items.filter((item, index, list) => item !== 'separator' || (index > 0 && list[index - 1] !== 'separator' && index < list.length - 1));
  for (const item of clean) {
    if (item === 'separator') { menu.append(make('div', 'pt-action-separator')); continue; }
    const button = make('button', item.danger ? 'pt-action-danger' : ''); button.type = 'button'; button.setAttribute('role', 'menuitem');
    button.innerHTML = icon(item.icon);
    button.append(make('span', '', item.label));
    button.addEventListener('click', done(item.run));
    menu.append(button);
  }
  if (backdrop) { backdrop.addEventListener('click', () => closeActionMenu()); document.body.append(backdrop); }
  document.body.append(menu);
  if (!sheet) {
    const box = menu.getBoundingClientRect();
    const view = window.visualViewport;
    const top = view?.offsetTop || 0; const bottom = top + (view?.height || window.innerHeight);
    const rect = point ? { left: point.x, right: point.x, top: point.y, bottom: point.y } : anchor.getBoundingClientRect();
    let y = rect.bottom + 6;
    if (y + box.height > bottom - 8) y = Math.max(top + 8, rect.top - box.height - 6);
    const x = point ? point.x : rect.right - box.width;
    menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - box.width - 8))}px`;
    menu.style.top = `${Math.max(top + 8, Math.min(y, bottom - box.height - 8))}px`;
  }
  const buttons = () => [...menu.querySelectorAll('button')];
  const onKey = event => {
    if (event.key === 'Escape') { event.preventDefault(); closeActionMenu({ restoreFocus: true }); return; }
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || !menu.contains(document.activeElement)) return;
    event.preventDefault();
    const list = buttons(); const at = list.indexOf(document.activeElement);
    const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? list.length - 1 : (at + step + list.length) % list.length;
    list[next]?.focus();
  };
  const onPointer = event => { if (!menu.contains(event.target) && !anchor?.contains?.(event.target)) closeActionMenu(); };
  const onClose = () => closeActionMenu();
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('pointerdown', onPointer, true);
  window.addEventListener('resize', onClose);
  scrollParent?.addEventListener('scroll', onClose, { passive: true });
  openMenu = { menu, backdrop, anchor, owner, cleanup: () => {
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('pointerdown', onPointer, true);
    window.removeEventListener('resize', onClose);
    scrollParent?.removeEventListener('scroll', onClose);
  } };
  (menu.querySelector(':scope > button') || buttons()[0])?.focus({ preventScroll: true });
  return menu;
}

// Liga o botão ⋯, o clique direito e o toque longo de uma mensagem ao menu.
export function bindMessageMenu(element, button, open) {
  button.addEventListener('click', () => actionMenuOwner() === element ? closeActionMenu() : open({ anchor: button }));
  element.addEventListener('contextmenu', event => {
    if (event.target.closest('button, input, textarea, audio, a')) return;
    event.preventDefault(); open({ anchor: button, point: { x: event.clientX, y: event.clientY } });
  });
  let hold;
  element.addEventListener('touchstart', event => {
    if (event.target.closest('button, input, textarea, audio, a')) return;
    hold = setTimeout(() => { navigator.vibrate?.(12); open({ anchor: button }); }, 500);
  }, { passive: true });
  for (const type of ['touchend', 'touchcancel', 'touchmove']) element.addEventListener(type, () => clearTimeout(hold), { passive: true });
}
