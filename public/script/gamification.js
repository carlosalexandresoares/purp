const token = localStorage.getItem('authToken');
if (!token) location.replace('/login.html');
const $ = id => document.getElementById(id);
let overview = null;
let historyCursor = null;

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
    try { await callback(); await loadOverview(); }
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

// Pergunta um texto num diálogo próprio (o prompt() do navegador não existe no app do Windows).
function askText(title, label) {
  return new Promise(resolve => {
    const dialog = element('dialog', '', 'game-ask');
    const form = document.createElement('form'); form.method = 'dialog';
    const input = document.createElement('input'); input.maxLength = 30; input.required = true; input.autocomplete = 'off';
    const caption = element('label', label); caption.append(input);
    const cancel = element('button', 'Cancelar', 'game-ask-cancel'); cancel.type = 'button';
    const confirmButton = element('button', 'Presentear'); confirmButton.type = 'submit';
    const buttons = element('div', '', 'game-ask-actions'); buttons.append(cancel, confirmButton);
    form.append(element('h2', title), caption, buttons); dialog.append(form); document.body.append(dialog);
    let answer = null;
    form.addEventListener('submit', () => { answer = input.value.trim() || null; });
    cancel.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => { dialog.remove(); resolve(answer); });
    dialog.showModal(); input.focus();
  });
}

async function giftItem(item) {
  const username = await askText(`Presentear "${item.title}" · ${item.price} moedas`, 'Nome de usuário de quem vai receber');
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

function appendHistory(transactions, reset = false) {
  const list = $('coin-history'); if (reset) list.replaceChildren();
  const reasonLabels = { MISSION: 'Missão coletada', ACHIEVEMENT: 'Conquista coletada', PURCHASE: 'Item adquirido',
    GIFT: 'Presente enviado', SEASON: 'Recompensa da temporada', STREAK_BONUS: 'Bônus de sequência de check-in' };
  for (const row of transactions) {
    const article = element('article', '', 'game-transaction');
    const label = document.createElement('div');
    label.append(element('span', reasonLabels[row.reason] || row.reason),
      element('small', new Date(row.createdAt).toLocaleString('pt-BR')));
    const amount = element('strong', `${row.amount > 0 ? '+' : ''}${row.amount}`);
    if (row.amount < 0) amount.classList.add('negative');
    amount.title = `Saldo após a operação: ${row.balanceAfter}`;
    article.append(label, amount); list.append(article);
  }
  if (!list.childElementCount) list.append(element('p', 'Nenhuma transação ainda.'));
  historyCursor = transactions.length === 20 ? transactions.at(-1).id : null;
  $('history-more').classList.toggle('hidden', !historyCursor);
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
    appendHistory(overview.transactions, true);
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

$('history-more').addEventListener('click', async () => {
  if (!historyCursor) return;
  const button = $('history-more'); button.disabled = true;
  try {
    const data = await request(`/api/gamification/ledger?cursor=${encodeURIComponent(historyCursor)}`);
    appendHistory(data.transactions); historyCursor = data.nextCursor;
    button.classList.toggle('hidden', !historyCursor);
  } catch (error) { $('game-status').textContent = error.message; }
  finally { button.disabled = false; }
});
if (token) {
  if (typeof io === 'function') window.ChatNotificationBadge?.attachSocket(io({ auth: { token } }));
  void loadOverview();
}
