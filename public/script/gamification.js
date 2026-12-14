const token = localStorage.getItem('authToken');
if (!token) location.replace('/login.html');
const $ = id => document.getElementById(id);
let overview = null;

async function request(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { Authorization: `Bearer ${token}`,
    ...(options.body ? { 'Content-Type': 'application/json' } : {}) } });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) { localStorage.removeItem('authToken'); location.replace('/login.html'); throw new Error('Sessão expirada.'); }
  if (!response.ok) throw new Error(data.message || 'Não foi possível concluir a ação.');
  return data;
}

function element(tag, text, className = '') {
  const node = document.createElement(tag); node.textContent = text; node.className = className; return node;
}

function action(label, callback) {
  const button = element('button', label); button.type = 'button';
  button.addEventListener('click', async () => {
    button.disabled = true;
    // A atualização da página limpa o aviso; um aviso deixado pela ação (como "Presente enviado") volta depois dela.
    try { $('game-status').textContent = ''; await callback(); const note = $('game-status').textContent; await loadOverview(); if (note) $('game-status').textContent = note; }
    catch (error) { $('game-status').textContent = error.message; button.disabled = false; }
  });
  return button;
}

function card(title, icon, description, subtitle) {
  const article = element('article', '', 'game-card');
  const heading = element('div', '', 'game-card-heading');
  heading.append(element('span', icon, 'game-card-icon'));
  const copy = document.createElement('div'); copy.append(element('h3', title), element('small', subtitle));
  heading.append(copy); article.append(heading, element('p', description)); return article;
}

// Prévia da moldura num avatar de exemplo (o mascote do Purp).
function framePreview(item) {
  const box = element('div', '', 'game-frame-preview');
  const wrap = element('div', '', 'avatar-frame-wrap');
  const avatar = element('div', '', 'game-frame-avatar');
  const sample = document.createElement('img'); sample.src = '/image/purp-mascot.png'; sample.alt = '';
  avatar.append(sample); wrap.append(avatar); box.append(wrap);
  window.PurpFrames?.apply(wrap, avatar, item.cssToken);
  return box;
}
const frameKind = item => item.type === 'FRAME' && window.PurpFrames?.has(item.cssToken)
  ? (window.PurpFrames.isAnimated(item.cssToken) ? ' · Animada' : ' · Estática') : '';

function previewLink(item) {
  const link = element('a', 'Ver no perfil', 'game-preview-link');
  link.href = `/perfil.html?preview=${encodeURIComponent(item.id)}`;
  return link;
}

function progress(article, current, target) {
  const bar = element('div', '', 'game-progress');
  const fill = document.createElement('span'); fill.style.width = `${Math.min(100, Math.round(current / target * 100))}%`;
  bar.append(fill); article.append(bar);
}

function renderMissions(missions) {
  const list = $('mission-list'); list.replaceChildren();
  for (const mission of missions) {
    const complete = mission.progress >= mission.target;
    const article = card(mission.title, mission.cadence === 'DAILY' ? '☀️' : '🗓️', mission.description,
      mission.cadence === 'DAILY' ? 'Diária' : 'Semanal');
    if (complete) article.classList.add('complete');
    progress(article, mission.progress, mission.target);
    const footer = element('div', '', 'game-card-footer');
    footer.append(element('strong', `${mission.progress}/${mission.target} · +${mission.coinReward} moedas`));
    if (mission.claimed) footer.append(element('span', 'Coletada', 'game-card-status'));
    else footer.append(action('Coletar', () => request(`/api/gamification/missions/${mission.id}/claim`, { method: 'POST' })));
    footer.querySelector('button')?.toggleAttribute('disabled', !complete);
    article.append(footer); list.append(article);
  }
}

function renderAchievements(achievements) {
  const list = $('achievement-list'); list.replaceChildren();
  for (const item of achievements) {
    const article = card(item.title, item.medal, item.description, item.unlockedAt ?
      `Desbloqueada em ${new Date(item.unlockedAt).toLocaleDateString('pt-BR')}` : 'Ainda bloqueada');
    article.classList.add(item.unlockedAt ? 'unlocked' : 'locked');
    progress(article, item.progress, item.target);
    const footer = element('div', '', 'game-card-footer');
    footer.append(element('strong', `${item.progress}/${item.target} · +${item.coinReward} moedas`));
    if (item.coinsClaimedAt) footer.append(element('span', 'Recompensa coletada', 'game-card-status'));
    else if (item.unlockedAt) footer.append(action('Coletar', () => request(`/api/gamification/achievements/${item.id}/claim`, { method: 'POST' })));
    if (item.unlockedAt) footer.append(action(item.featured ? '★ Na vitrine' : '☆ Pôr na vitrine', () => request(`/api/gamification/achievements/${item.id}/feature`,
      { method: 'PUT', body: JSON.stringify({ featured: !item.featured }) })));
    if (item.secret) article.classList.add(item.unlockedAt ? 'secret-unlocked' : 'secret-locked');
    article.append(footer); list.append(article);
  }
}

const typeLabels = { FRAME: 'Moldura de avatar', TITLE: 'Título especial', PROFILE_THEME: 'Tema de perfil',
  APP_THEME: 'Tema do app', NAME_COLOR: 'Cor do nome', ENTRY_EFFECT: 'Efeito de entrada' };
const typeIcons = { FRAME: '◉', TITLE: '✦', PROFILE_THEME: '✧', APP_THEME: '🎨', NAME_COLOR: '🖌', ENTRY_EFFECT: '🎆' };
const iconFor = item => typeIcons[item.type] || '✧';

// Amostra visual dos itens novos: cores do tema, nome colorido e efeito de entrada.
function itemSample(item) {
  if (item.type === 'APP_THEME') {
    const sample = element('div', '', `game-sample pt-theme-sample`); sample.dataset.appThemeSample = item.cssToken;
    for (let index = 0; index < 4; index += 1) sample.append(element('span', ''));
    const mascot = document.createElement('img'); mascot.src = `/image/mascot/${item.cssToken}.png`; mascot.alt = '';
    mascot.dataset.keepMascot = ''; mascot.className = 'pt-theme-mascot'; sample.append(mascot);
    return sample;
  }
  if (item.type === 'NAME_COLOR') {
    const sample = element('div', '', 'game-sample game-sample-name');
    sample.append(element('strong', 'SeuNome', `pt-name-color pt-name-${item.cssToken}`));
    return sample;
  }
  if (item.type === 'ENTRY_EFFECT') {
    const sample = element('div', '', `game-sample pt-entry-sample pt-entry-${item.cssToken}`);
    sample.append(element('span', { stars: '✨', sakura: '🌸', fire: '🔥', thunder: '⚡' }[item.cssToken] || '✨'), element('small', 'Fulano chegou!'));
    return sample;
  }
  return null;
}

// Mantém o tema do app salvo neste aparelho para aplicar antes de a página carregar.
function rememberAppTheme(inventory) {
  const theme = inventory.find(entry => entry.equipped && entry.item?.type === 'APP_THEME')?.item.cssToken || '';
  window.PurpAppTheme?.set(theme);
}

// Escolhe quem recebe o presente: a lista começa com quem a pessoa segue, e a busca encontra qualquer nome.
// Também dá para digitar o nome de usuário direto. É um diálogo próprio porque o prompt() não existe no app do Windows.
function pickRecipient(item) {
  return new Promise(resolve => {
    const dialog = element('dialog', '', 'game-ask game-gift');
    const form = document.createElement('form'); form.method = 'dialog';
    const input = document.createElement('input'); input.maxLength = 30; input.required = true; input.autocomplete = 'off';
    input.type = 'search'; input.placeholder = 'Buscar ou digitar o nome de usuário'; input.setAttribute('aria-label', 'Nome de usuário de quem vai receber');
    const heading = element('p', 'Pessoas que você segue', 'game-gift-heading');
    const list = element('div', '', 'game-gift-list'); list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', 'Pessoas');
    const cancel = element('button', 'Cancelar', 'game-ask-cancel'); cancel.type = 'button';
    const confirmButton = element('button', 'Presentear'); confirmButton.type = 'submit'; confirmButton.disabled = true;
    const buttons = element('div', '', 'game-ask-actions'); buttons.append(cancel, confirmButton);
    form.append(element('h2', `Presentear "${item.title}"`), element('p', `${item.price} moedas saem do seu saldo.`, 'game-gift-price'),
      input, heading, list, buttons);
    dialog.append(form); document.body.append(dialog);
    let answer = null, timer = 0, ticket = 0;
    let chosen = '';
    // O nome só aparece no botão quando a pessoa foi escolhida na lista; um nome digitado à mão também pode ser enviado.
    const syncButton = () => {
      const typed = input.value.trim().replace(/^@/, '');
      if (chosen && typed.toLowerCase() !== chosen.toLowerCase()) chosen = '';
      confirmButton.disabled = !typed; confirmButton.textContent = chosen ? `Presentear ${chosen}` : 'Presentear';
    };
    const select = (user, row) => {
      list.querySelectorAll('[aria-selected="true"]').forEach(node => node.setAttribute('aria-selected', 'false'));
      row.setAttribute('aria-selected', 'true'); input.value = user.username; chosen = user.username; syncButton();
    };
    const render = (users, query) => {
      heading.textContent = query ? 'Resultados' : 'Pessoas que você segue';
      list.replaceChildren();
      if (!users.length) {
        list.append(element('p', query ? 'Ninguém encontrado com esse nome. Confira se está escrito certo.'
          : 'Você ainda não segue ninguém. Digite o nome de usuário de quem vai receber.', 'game-gift-empty'));
        return;
      }
      for (const user of users) {
        const row = element('button', '', 'game-gift-person'); row.type = 'button'; row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', String(chosen.toLowerCase() === user.username.toLowerCase()));
        const face = element('span', '', 'game-gift-avatar');
        if (user.avatar) { const img = document.createElement('img'); img.src = user.avatar; img.alt = ''; img.loading = 'lazy'; face.append(img); }
        else face.textContent = (user.username[0] || '?').toUpperCase();
        const text = element('span', '', 'game-gift-text'); text.append(element('strong', user.username));
        const note = user.hasItem ? 'Já tem este item' : (query && user.following ? 'Você segue' : '');
        if (note) text.append(element('small', note));
        row.append(face, text);
        if (user.hasItem) { row.disabled = true; row.title = `${user.username} já tem este item`; }
        else {
          row.addEventListener('click', () => select(user, row));
          row.addEventListener('dblclick', () => { select(user, row); form.requestSubmit(); });
        }
        list.append(row);
      }
    };
    const load = async () => {
      const query = input.value.trim().replace(/^@/, ''); const mine = ++ticket;
      if (query.length === 1) return;
      list.setAttribute('aria-busy', 'true');
      try {
        const data = await request(`/api/gamification/gift-recipients?item=${encodeURIComponent(item.id)}${query ? `&q=${encodeURIComponent(query)}` : ''}`);
        if (mine === ticket) render(data.users || [], query);
      } catch (error) { if (mine === ticket) { list.replaceChildren(element('p', error.message, 'game-gift-empty')); } }
      finally { if (mine === ticket) list.removeAttribute('aria-busy'); }
    };
    input.addEventListener('input', () => { syncButton(); clearTimeout(timer); timer = setTimeout(load, 250); });
    form.addEventListener('submit', () => { answer = input.value.trim() || null; });
    cancel.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => { clearTimeout(timer); dialog.remove(); resolve(answer); });
    dialog.showModal(); input.focus(); load();
  });
}

async function giftItem(item) {
  const username = await pickRecipient(item);
  if (!username) return;
  const result = await request(`/api/gamification/items/${item.id}/gift`, { method: 'POST', body: JSON.stringify({ username: username.trim() }) });
  $('game-status').textContent = `Presente enviado para ${result.recipient}! 🎁`;
}
function renderShop(items) {
  const list = $('shop-list'); list.replaceChildren();
  for (const item of items) {
    const article = card(item.title, iconFor(item),
      item.description, `${typeLabels[item.type] || item.type} · ${item.rarity}${frameKind(item)}`);
    if (item.type === 'FRAME') article.prepend(framePreview(item));
    const sample = itemSample(item); if (sample) article.prepend(sample);
    const footer = element('div', '', 'game-card-footer'); footer.append(element('strong', `${item.price} moedas`));
    if (item.owned) footer.append(element('span', 'Adquirido', 'game-card-status'));
    else footer.append(action('Comprar', () => request(`/api/gamification/items/${item.id}/purchase`, { method: 'POST' })));
    footer.append(action('🎁 Presentear', () => giftItem(item)));
    if (['FRAME', 'TITLE', 'PROFILE_THEME'].includes(item.type)) footer.append(previewLink(item));
    article.append(footer); list.append(article);
  }
}

function renderInventory(inventory) {
  const list = $('inventory-list'); list.replaceChildren();
  if (!inventory.length) { list.append(element('p', 'Você ainda não adquiriu cosméticos.')); return; }
  for (const entry of inventory) {
    if (!entry.item) continue;
    const item = entry.item;
    const article = card(item.title, iconFor(item),
      item.description, `${typeLabels[item.type] || item.type}${frameKind(item)}`);
    if (item.type === 'FRAME') article.prepend(framePreview(item));
    const sample = itemSample(item); if (sample) article.prepend(sample);
    const footer = element('div', '', 'game-card-footer');
    footer.append(element('strong', entry.equipped ? 'Em uso' : 'No inventário'));
    footer.append(action(entry.equipped ? 'Remover' : 'Equipar', () => request(`/api/gamification/items/${item.id}/equip`,
      { method: entry.equipped ? 'DELETE' : 'PUT' })));
    if (!entry.equipped && ['FRAME', 'TITLE', 'PROFILE_THEME'].includes(item.type)) footer.append(previewLink(item));
    article.append(footer); list.append(article);
  }
}

async function loadOverview() {
  $('game-status').textContent = 'Atualizando sua jornada...';
  try {
    overview = await request('/api/gamification/overview');
    $('coin-balance').textContent = overview.balance.toLocaleString('pt-BR');
    renderMissions(overview.missions); renderAchievements(overview.achievements);
    renderShop(overview.catalog); renderInventory(overview.inventory);
    rememberAppTheme(overview.inventory);
    void loadSeason();
    $('game-status').textContent = '';
  } catch (error) { $('game-status').textContent = error.message; }
}

// Temporada mensal: XP do mês libera recompensas.
async function loadSeason() {
  const box = $('season-track'); if (!box) return;
  try {
    const data = await request('/api/gamification/season');
    const top = data.tiers.at(-1).xp;
    $('season-summary').textContent = `Temporada ${data.season.split('-').reverse().join('/')} · ${data.xp.toLocaleString('pt-BR')} XP neste mês · termina em ${new Date(data.endsAt).toLocaleDateString('pt-BR')}`;
    const bar = $('season-progress'); bar.style.width = `${Math.min(100, Math.round(data.xp / top * 100))}%`;
    box.replaceChildren();
    for (const tier of data.tiers) {
      const step = element('article', '', `season-tier${tier.reached ? ' reached' : ''}${tier.claimed ? ' claimed' : ''}`);
      step.append(element('strong', `Nível ${tier.tier}`), element('small', `${tier.xp} XP`),
        element('span', `+${tier.coins} moedas${tier.itemId ? ' + título Campeão da Temporada' : ''}`));
      if (tier.claimed) step.append(element('em', 'Coletado'));
      else if (tier.reached) step.append(action('Coletar', () => request(`/api/gamification/season/${tier.tier}/claim`, { method: 'POST' })));
      box.append(step);
    }
  } catch (error) { $('season-summary').textContent = error.message; }
}

// Cada parte (temporada, missões, conquistas, loja, inventário) é uma aba própria: só a escolhida aparece.
const SECTIONS = ['season', 'missions', 'achievements', 'shop', 'inventory'];
function showSection(id, scroll = false) {
  const current = SECTIONS.includes(id) ? id : 'season';
  for (const section of SECTIONS) $(section).hidden = section !== current;
  for (const link of document.querySelectorAll('.game-section-nav a')) {
    if (link.getAttribute('href') === `#${current}`) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
  }
  if (scroll) document.querySelector('.game-section-nav')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
}
document.querySelector('.game-section-nav')?.addEventListener('click', event => {
  const link = event.target.closest('a[href^="#"]'); if (!link) return;
  event.preventDefault();
  const id = link.getAttribute('href').slice(1);
  history.replaceState(null, '', `#${id}`);
  showSection(id, true);
});
window.addEventListener('hashchange', () => showSection(location.hash.slice(1)));
showSection(location.hash.slice(1));
if (token) {
  if (typeof io === 'function') window.ChatNotificationBadge?.attachSocket(io({ auth: { token } }));
  void loadOverview();
}
