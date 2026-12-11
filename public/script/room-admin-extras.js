// Painel "Gerenciar chat": modo lento, palavras bloqueadas e cargos com nome e cor.
import state from './state.js';

async function request(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { Authorization: `Bearer ${state.token}`,
    ...(options.body ? { 'Content-Type': 'application/json' } : {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'Não foi possível concluir a ação.');
  return data;
}
const make = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };
const base = () => `/api/rooms/${encodeURIComponent(state.roomId)}`;
const slowLabel = seconds => !seconds ? 'Desligado' : seconds >= 60 ? `${seconds / 60} min` : `${seconds} s`;

export function renderRoomAdminExtras(data, reload) {
  let section = document.getElementById('pt-room-admin-extras');
  if (!section) {
    section = make('section', 'pt-room-admin'); section.id = 'pt-room-admin-extras';
    document.getElementById('manage-members-section')?.before(section);
  }
  section.replaceChildren();
  const status = make('p', 'pt-admin-status'); status.setAttribute('role', 'status');

  // Regras de envio
  const rules = make('form', 'pt-admin-block');
  rules.append(make('h3', '', 'Regras de envio'), make('p', 'manage-help', 'Donos e coadmins não ficam sujeitos a estas regras.'));
  const slowLabelEl = make('label', '', 'Modo lento ');
  const slow = make('select'); slow.name = 'slowModeSeconds';
  for (const seconds of data.slowModeOptions || [0]) {
    const option = make('option', '', slowLabel(seconds)); option.value = String(seconds);
    option.selected = seconds === data.room.slowModeSeconds; slow.append(option);
  }
  slowLabelEl.append(slow);
  const wordsLabel = make('label', '', 'Palavras bloqueadas (uma por linha ou separadas por vírgula)');
  const words = make('textarea'); words.rows = 3; words.maxLength = 4000; words.value = data.room.blockedWords || '';
  words.placeholder = 'Ex.: palavrão, spam, link-proibido';
  wordsLabel.append(words);
  const saveRules = make('button', '', 'Salvar regras'); saveRules.type = 'submit';
  rules.append(slowLabelEl, wordsLabel, saveRules);
  rules.addEventListener('submit', async event => {
    event.preventDefault(); saveRules.disabled = true; status.textContent = '';
    try {
      await request(`${base()}/rules`, { method: 'PATCH', body: JSON.stringify({ slowModeSeconds: Number(slow.value), blockedWords: words.value }) });
      status.textContent = 'Regras salvas.';
    } catch (error) { status.textContent = error.message; }
    finally { saveRules.disabled = false; }
  });

  // Cargos
  const rolesBlock = make('div', 'pt-admin-block');
  rolesBlock.append(make('h3', '', 'Cargos da comunidade'), make('p', 'manage-help', 'Cargos aparecem ao lado do nome nas mensagens. Eles são só um rótulo: as permissões continuam sendo de dono, coadmin e membro.'));
  const list = make('div', 'pt-role-list');
  for (const role of data.customRoles || []) {
    const row = make('div', 'pt-role-row');
    const chip = make('span', 'pt-role-badge', role.name); chip.style.setProperty('--role-color', role.color);
    const remove = make('button', 'remove-member', 'Excluir'); remove.type = 'button';
    remove.addEventListener('click', async () => {
      if (!confirm(`Excluir o cargo ${role.name}? Quem tem este cargo fica sem cargo.`)) return;
      try { await request(`${base()}/custom-roles/${encodeURIComponent(role.id)}`, { method: 'DELETE' }); await reload(); }
      catch (error) { status.textContent = error.message; }
    });
    row.append(chip, remove); list.append(row);
  }
  if (!data.customRoles?.length) list.append(make('p', 'manage-help', 'Nenhum cargo criado ainda.'));
  const create = make('form', 'pt-role-create');
  const name = make('input'); name.maxLength = 30; name.minLength = 2; name.required = true; name.placeholder = 'Nome do cargo (ex.: Artista)'; name.setAttribute('aria-label', 'Nome do cargo');
  const color = make('input'); color.type = 'color'; color.value = '#a855f7'; color.setAttribute('aria-label', 'Cor do cargo');
  const add = make('button', '', 'Criar cargo'); add.type = 'submit';
  create.append(name, color, add);
  create.addEventListener('submit', async event => {
    event.preventDefault(); add.disabled = true;
    try { await request(`${base()}/custom-roles`, { method: 'POST', body: JSON.stringify({ name: name.value.trim(), color: color.value }) }); await reload(); }
    catch (error) { status.textContent = error.message; add.disabled = false; }
  });

  const assign = make('form', 'pt-role-assign');
  const member = make('select'); member.setAttribute('aria-label', 'Participante');
  member.append(Object.assign(make('option', '', 'Escolha um participante'), { value: '' }));
  for (const item of data.members || []) {
    const option = make('option', '', item.user.username); option.value = item.user.id; option.dataset.roleId = item.customRoleId || ''; member.append(option);
  }
  const role = make('select'); role.setAttribute('aria-label', 'Cargo');
  role.append(Object.assign(make('option', '', 'Sem cargo'), { value: '' }));
  for (const item of data.customRoles || []) role.append(Object.assign(make('option', '', item.name), { value: item.id }));
  member.addEventListener('change', () => { role.value = member.selectedOptions[0]?.dataset.roleId || ''; });
  const apply = make('button', '', 'Aplicar cargo'); apply.type = 'submit';
  assign.append(member, role, apply);
  assign.addEventListener('submit', async event => {
    event.preventDefault();
    if (!member.value) { status.textContent = 'Escolha um participante.'; return; }
    apply.disabled = true;
    try {
      await request(`${base()}/members/${encodeURIComponent(member.value)}/custom-role`, { method: 'PUT', body: JSON.stringify({ roleId: role.value || null }) });
      status.textContent = 'Cargo atualizado.'; await reload();
    } catch (error) { status.textContent = error.message; }
    finally { apply.disabled = false; }
  });
  rolesBlock.append(list, create, ...(data.customRoles?.length ? [assign] : []));

  section.append(rules, rolesBlock, status);
}
