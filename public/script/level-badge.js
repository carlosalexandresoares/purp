// Selo de nível do Purp: emblema "LV n" que muda de formato e cor conforme o nível,
// opcionalmente preso a uma pílula com um texto (nome ou título).
(() => {
  // [nível máximo da faixa, formato, cor clara, cor escura, cor da pílula]
  const TIERS = [
    [3, 'circle', '#9af0a6', '#26985a', '#1f6b45'],
    [6, 'circle', '#7fdcff', '#2563eb', '#1e4fb5'],
    [9, 'shield', '#ffe08a', '#d18a0f', '#8a5a0b'],
    [12, 'hex', '#d4a5ff', '#6d28d9', '#56229e'],
    [15, 'hex', '#ffa3d1', '#d61f74', '#9c1658'],
    [18, 'star', '#ffb27a', '#d9361c', '#9e2814'],
    [20, 'star', '#fff1a8', '#b8860b', '#1c1424'],
  ];
  const SHAPES = {
    circle: '<circle cx="20" cy="20" r="17"/>',
    shield: '<path d="M8,9L11.5,3.5L16,7.5L20,2.5L24,7.5L28.5,3.5L32,9L35,10V21C35,29.5 28.5,35.5 20,38C11.5,35.5 5,29.5 5,21V10Z"/>',
    hex: '<path d="M20,2L36,11V29L20,38L4,29V11Z"/>',
    star: '<path d="M20,1L24.6,8.9L33.4,6.6L31.1,15.4L39,20L31.1,24.6L33.4,33.4L24.6,31.1L20,39L15.4,31.1L6.6,33.4L8.9,24.6L1,20L8.9,15.4L6.6,6.6L15.4,8.9Z"/>',
  };
  let uid = 0;
  const tierFor = level => TIERS.find(tier => level <= tier[0]) || TIERS[TIERS.length - 1];

  function badgeSvg(level) {
    const [, shape, light, dark] = tierFor(level);
    const id = `lvg${++uid}`;
    const legendary = level > 18;
    return `<svg viewBox="0 0 40 40" aria-hidden="true" focusable="false"><defs>` +
      `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${light}"/><stop offset="1" stop-color="${dark}"/></linearGradient></defs>` +
      `<g fill="url(#${id})" stroke="${legendary ? '#ffe9a0' : '#fff'}" stroke-width="2.4" stroke-linejoin="round">${SHAPES[shape]}</g>` +
      (legendary ? `<g fill="#1c1424" opacity=".55">${SHAPES[shape].replace('/>', ' transform="translate(20 20) scale(.72) translate(-20 -20)"/>')}</g>` : '') +
      `<ellipse cx="20" cy="12" rx="11" ry="6" fill="#fff" opacity=".22"/>` +
      `<g fill="#fff" stroke="${dark}" stroke-width="2.2" paint-order="stroke" font-family="Arial Black, Arial, sans-serif" font-weight="900" text-anchor="middle">` +
      `<text x="20" y="17" font-size="8">LV</text><text x="20" y="30.5" font-size="${level > 9 ? 13 : 15}">${level}</text></g></svg>`;
  }

  // Emblema sozinho (size em px) ou com pílula de texto ao lado.
  function badge(level, { text = '', size = 26, title = '' } = {}) {
    const value = Math.max(1, Math.min(20, Number(level) || 1));
    const tier = tierFor(value);
    const root = document.createElement('span');
    root.className = text ? 'lv-pill' : 'lv-badge';
    root.dataset.level = String(value);
    root.style.setProperty('--lv-size', `${size}px`);
    root.style.setProperty('--lv-color', tier[4]);
    root.style.setProperty('--lv-light', tier[2]);
    root.setAttribute('role', 'img');
    root.setAttribute('aria-label', `Nível ${value}${title || text ? ` — ${title || text}` : ''}`);
    if (title) root.title = title;
    const icon = document.createElement('span');
    icon.className = 'lv-icon';
    icon.innerHTML = badgeSvg(value);
    root.append(icon);
    if (text) {
      const label = document.createElement('span');
      label.className = 'lv-text';
      label.textContent = text;
      root.append(label);
    }
    return root;
  }

  window.PurpLevel = { badge, tierFor };
})();
