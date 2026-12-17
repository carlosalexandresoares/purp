(() => {
  // Pedidos de /api/auth/me feitos ao mesmo tempo por partes diferentes da página viram um só
  // (cada parte recebe sua cópia da resposta). Qualquer alteração (POST, PATCH...) descarta o compartilhado.
  if (!window.__purpSharedFetch) {
    window.__purpSharedFetch = true;
    const baseFetch = window.fetch.bind(window);
    const SHARED = /^\/api\/auth\/me(?:\?|$)/;
    const SHARE_MS = 3000;
    const shared = new Map();
    const authOf = options => {
      const headers = options?.headers;
      if (!headers) return '';
      return headers instanceof Headers ? headers.get('Authorization') || '' : headers.Authorization || headers.authorization || '';
    };
    window.fetch = (input, options) => {
      const method = String(options?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
      if (method !== 'GET' && method !== 'HEAD') { shared.clear(); return baseFetch(input, options); }
      let path = null;
      if (typeof input === 'string') try {
        const url = new URL(input, location.href);
        if (url.origin === location.origin) path = url.pathname + url.search;
      } catch { /* endereço inválido: segue normal */ }
      if (!path || !SHARED.test(path)) return baseFetch(input, options);
      const key = `${path}|${authOf(options)}`;
      let request = shared.get(key);
      if (!request) {
        // O pedido compartilhado não usa o sinal de cancelamento de ninguém; cada chamador desiste só do seu.
        request = baseFetch(input, { ...options, signal: undefined });
        shared.set(key, request);
        setTimeout(() => { if (shared.get(key) === request) shared.delete(key); }, SHARE_MS);
        request.then(response => { if (!response.ok) shared.delete(key); }, () => shared.delete(key));
      }
      const copy = request.then(response => response.clone());
      const signal = options?.signal;
      if (!signal) return copy;
      if (signal.aborted) return Promise.reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      return new Promise((resolve, reject) => {
        const abort = () => reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
        signal.addEventListener('abort', abort, { once: true });
        copy.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
      });
    };
  }

  const storageKey = 'purpverse-theme';
  const saved = (() => { try { return localStorage.getItem(storageKey); } catch { return null; } })();
  const preferred = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  document.documentElement.dataset.theme = saved === 'light' || saved === 'dark' ? saved : preferred;
  function syncBrowserChrome() {
    const light = document.documentElement.dataset.theme === 'light';
    document.querySelector('link[rel="icon"]')?.setAttribute('href', '/image/purp-mascot.png');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#f8f3ff' : '#0b0716');
  }
  syncBrowserChrome();

  // Estilos dos recursos novos (stories, temas, reações...) em todas as páginas.
  if (!document.querySelector('link[data-purp-extras]')) {
    const extras = document.createElement('link'); extras.rel = 'stylesheet'; extras.href = '/style/purp-extras.css?v=15';
    extras.dataset.purpExtras = '1'; document.head.append(extras);
  }

  // Tema do app comprado na loja: aplicado antes de desenhar a página e sincronizado com a conta.
  // O tema troca o roxo da marca em todas as folhas de estilo (cores, degradês, sombras) pela cor do tema,
  // mantendo as outras cores (verde de online, vermelho de erro, dourado das moedas...), e troca o mascote.
  const appThemeKey = 'purp-app-theme';
  const THEME_SPECS = {
    sakura: { hue: 328, spread: 0.2, sat: 1, dim: 0, meta: '#1a0b14' },
    ocean: { hue: 205, spread: 0.25, sat: 1, dim: 0.06, meta: '#06121f' },
    forest: { hue: 146, spread: 0.22, sat: 0.92, dim: 0.13, meta: '#07140d' },
    sunset: { hue: 22, spread: 0.18, sat: 1, dim: 0.1, meta: '#1a0d08' },
    'midnight-gold': { hue: 43, spread: 0.08, sat: 1, dim: 0.16, darkSat: 0.16, meta: '#050505' },
    // Preto absoluto (bom para AMOLED): fundos escurecem até quase preto e os destaques viram cinza-prata frio.
    'midnight-black': { hue: 222, spread: 0.04, sat: 0.2, dim: 0.12, darkSat: 0.1, darkL: 0.45, meta: '#000000' },
  };
  const APP_THEMES = Object.keys(THEME_SPECS);
  const SKIP_SELECTOR = /danger|data-app-theme|pt-theme-sample|pt-entry|pt-name-|st-bg-|frame-(?:ember|amethyst)|theme-(?:night|aurora)/;
  const COLOR = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|rgba?\([^()]*\)|hsla?\([^()]*\)/gi;
  let activeSpec = null;
  let activeTheme = '';
  const records = [];
  const seenSheets = new WeakSet();
  const lightMode = () => document.documentElement.dataset.theme === 'light';

  function parseColor(text) {
    let r, g, b, a = 1;
    if (text[0] === '#') {
      let hex = text.slice(1);
      if (hex.length <= 4) hex = [...hex].map(char => char + char).join('');
      r = parseInt(hex.slice(0, 2), 16); g = parseInt(hex.slice(2, 4), 16); b = parseInt(hex.slice(4, 6), 16);
      if (hex.length === 8) a = parseInt(hex.slice(6, 8), 16) / 255;
      return { ...rgbToHsl(r, g, b), a, form: hex.length === 8 ? 'hex8' : 'hex' };
    }
    const parts = text.slice(text.indexOf('(') + 1, -1).split(/[\s,/]+/).filter(Boolean);
    if (parts.length < 3 || parts.some(part => /[a-z]/i.test(part.replace(/deg|%/g, '')))) return null;
    const value = (part, scale) => part.endsWith('%') ? parseFloat(part) / 100 * scale : parseFloat(part);
    if (parts[3] !== undefined) a = parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
    if (/^hsl/i.test(text)) return { h: parseFloat(parts[0]), s: parseFloat(parts[1]) / 100, l: parseFloat(parts[2]) / 100, a, form: 'func' };
    r = value(parts[0], 255); g = value(parts[1], 255); b = value(parts[2], 255);
    return { ...rgbToHsl(r, g, b), a, form: 'func' };
  }
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    if (max === min) return { h: 0, s: 0, l };
    const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: h * 60, s, l };
  }
  function hslToHex(h, s, l, a) {
    const k = n => (n + h / 30) % 12, m = s * Math.min(l, 1 - l);
    const f = n => Math.round(255 * (l - m * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))).toString(16).padStart(2, '0');
    return `#${f(0)}${f(8)}${f(4)}${a < 1 ? Math.round(a * 255).toString(16).padStart(2, '0') : ''}`;
  }
  // Roxo, violeta, índigo e magenta da marca (com saturação perceptível) mudam; o resto fica.
  function mapColor(text, spec) {
    const color = parseColor(text);
    if (!color || color.s < 0.12) return text;
    const h = ((color.h % 360) + 360) % 360;
    // Os fundos escuros azul-marinho da marca também entram; azuis claros e vivos ficam.
    if (h > 340 || h < (color.l < 0.32 ? 218 : color.s < 0.6 ? 221 : 232)) return text;
    let { s, l } = color;
    const hue = (spec.hue + (h - 280) * spec.spread + 360) % 360;
    if (l < 0.22) {
      s *= spec.darkSat ?? 0.85;
      if (spec.darkL && !lightMode()) l *= spec.darkL;
    } else s = Math.min(1, s * spec.sat);
    // Amarelo, laranja e verde parecem mais claros que o roxo: escurece os tons médios para o texto branco continuar legível.
    const bump = Math.max(0, 1 - Math.abs(l - 0.55) / 0.22);
    // No modo claro o fundo é branco: os tons médios escurecem mais para o texto colorido continuar legível.
    l = Math.max(0, l - (lightMode() ? spec.dim * 1.2 + 0.08 : spec.dim) * bump);
    return hslToHex(hue, s, l, color.a);
  }
  function recolorValue(value, spec) { return value.replace(COLOR, match => mapColor(match, spec)); }

  // Modo claro: muitas regras foram escritas só para o fundo escuro (texto lilás-claro, cartões quase pretos, bordas escuras).
  // Nessas regras o texto claro escurece, o fundo escuro clareia e a borda escura suaviza. Regras feitas para o modo claro
  // (html[data-theme="light"] ...) e áreas que são escuras de propósito (stories, vídeo, visualizadores) ficam como estão.
  const LIGHT_SKIP = /data-theme|\.st-|youtube|video|player|pip|lightbox|viewer|backdrop|pt-entry|pt-theme-sample|tooltip|toast|frame|voice|screen-share|game-sample|pt-name|level-badge|lv-|xp-bar|profile-cover|banner|hero-visual|orbit|mini-player|dm-media|media-viewer/;
  function lightColor(text, kind) {
    const color = parseColor(text);
    if (!color || color.a < 0.3) return text;
    let { h, s, l } = color;
    if (kind === 'field') {
      if (l <= 0.6) return text;
      l = Math.min(0.2, 0.16 + (1 - l) * 0.9); s = Math.min(s, 0.5);
    } else if (kind === 'text') {
      if (l <= 0.6 || l >= 0.965) return text;
      l = Math.min(0.34, Math.max(0.16, 0.16 + (1 - l) * 0.9));
    } else if (kind === 'bg') {
      if (l >= 0.24 || l < 0.03) return text;
      l = 0.985 - l * 0.5; s *= 0.7;
    } else {
      if (l >= 0.3 || l < 0.03) return text;
      l = 0.84; s *= 0.6;
    }
    return hslToHex(h, s, l, color.a);
  }
  function lightKind(prop) {
    if (prop === 'color' || prop === '-webkit-text-fill-color' || prop === 'caret-color' || prop === 'fill') return 'text';
    if (prop.startsWith('background')) return 'bg';
    if (prop.startsWith('border') || prop.startsWith('outline') || prop === 'column-rule-color') return 'border';
    return null;
  }
  // Texto e fundo da mesma regra andam juntos: texto branco sobre fundo escuro próprio fica como está,
  // e o texto só escurece se o fundo da própria regra também clareia (ou se a regra não tem fundo).
  function lightAllowed(record) {
    const kind = !record.prop.startsWith('--') && !LIGHT_SKIP.test(record.selector) ? lightKind(record.prop) : null;
    if (!kind || !record.rule) return kind;
    // Campos de formulário escuros com texto branco viram campos claros com texto escuro.
    if (/input|textarea|select/.test(record.selector) && record.rule.bgL !== null && record.rule.bgL < 0.24) return kind === 'text' ? 'field' : kind;
    const { bgL, fgL } = record.rule;
    if (kind === 'text' && bgL !== null && (bgL >= 0.24 && bgL < 0.6 || bgL < 0.03)) return null;
    if (kind === 'bg' && fgL !== null && fgL >= 0.95) return null;
    return kind;
  }
  function transform(record) {
    let value = record.value;
    if (record.light === undefined) {
      record.light = lightAllowed(record);
      record.theme = !SKIP_SELECTOR.test(record.selector);
    }
    if (record.light && lightMode()) value = value.replace(COLOR, match => lightColor(match, record.light));
    if (activeSpec && record.theme) value = recolorValue(value, activeSpec);
    return value;
  }
  const engineOn = () => Boolean(activeSpec) || lightMode();

  function collect(rules, list, parentSelector = '') {
    for (const rule of rules) {
      if (rule.styleSheet) { try { collectSheet(rule.styleSheet, list); } catch { /* outra origem */ } continue; }
      const selector = rule.selectorText || rule.name || rule.keyText && parentSelector || parentSelector;
      if (rule.style) {
        let info = null;
        const lightness = text => { const match = (text || '').match(COLOR); COLOR.lastIndex = 0; const color = match && parseColor(match[0]); return color && color.a >= 0.5 ? color.l : null; };
        const ruleInfo = () => info || (info = { bgL: lightness(rule.style.getPropertyValue('background-color') || rule.style.getPropertyValue('background-image')),
          fgL: lightness(rule.style.getPropertyValue('color')) });
        for (let index = 0; index < rule.style.length; index += 1) {
          const prop = rule.style[index];
          const value = rule.style.getPropertyValue(prop);
          if (!value || !COLOR.test(value)) { COLOR.lastIndex = 0; continue; }
          COLOR.lastIndex = 0;
          list.push({ style: rule.style, prop, value, priority: rule.style.getPropertyPriority(prop), selector, rule: ruleInfo() });
        }
      }
      if (rule.cssRules) collect(rule.cssRules, list, rule.name ? `@${rule.name}` : rule.selectorText || parentSelector);
    }
  }
  function collectSheet(sheet, list) {
    if (seenSheets.has(sheet)) return;
    let rules;
    try { rules = sheet.cssRules; } catch { return; }
    if (sheet.href && new URL(sheet.href).origin !== location.origin) return;
    seenSheets.add(sheet);
    collect(rules, list);
  }
  function paint(list) {
    for (const record of list) {
      const next = transform(record);
      if (record.style.getPropertyValue(record.prop) !== next) record.style.setProperty(record.prop, next, record.priority);
    }
  }
  function scanSheets() {
    const fresh = [];
    for (const sheet of document.styleSheets) collectSheet(sheet, fresh);
    if (!fresh.length) return;
    records.push(...fresh);
    if (engineOn()) paint(fresh);
  }

  const MASCOT = /\/image\/purp-mascot\.png|\/image\/mascot\/[a-z-]+\.png/;
  const mascotUrl = () => activeTheme ? `/image/mascot/${activeTheme}.png` : '/image/purp-mascot.png';
  function swapMascots(root = document) {
    const url = mascotUrl();
    for (const image of root.querySelectorAll?.('img[src*="mascot"]:not([data-keep-mascot]), link[rel~="icon"][href*="mascot"]') || []) {
      const attr = image.tagName === 'LINK' ? 'href' : 'src';
      const current = image.getAttribute(attr) || '';
      if (MASCOT.test(current) && !current.endsWith(url)) image.setAttribute(attr, current.replace(MASCOT, url));
    }
  }

  function applyAppTheme(theme) {
    const next = APP_THEMES.includes(theme) ? theme : '';
    if (next) document.documentElement.dataset.appTheme = next;
    else delete document.documentElement.dataset.appTheme;
    const changed = next !== activeTheme;
    activeTheme = next; activeSpec = THEME_SPECS[next] || null;
    document.documentElement.style.setProperty('--pv-logo', `url('${mascotUrl()}')`);
    if (engineOn()) scanSheets();
    if (changed) paint(records);
    swapMascots();
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta && activeSpec && !lightMode()) meta.setAttribute('content', activeSpec.meta);
  }
  // Folhas e imagens que chegam depois (CSS injetado, avatares, telas abertas pelo JavaScript).
  document.addEventListener('load', event => {
    if (!engineOn()) return;
    if (event.target?.tagName === 'LINK' || event.target?.tagName === 'STYLE') scanSheets();
  }, true);
  new MutationObserver(mutations => {
    let sheets = false;
    for (const mutation of mutations) {
      if (mutation.type === 'attributes' && mutation.attributeName === 'data-theme' && mutation.target === document.documentElement) {
        scanSheets(); paint(records); continue;
      }
      if (!engineOn()) continue;
      if (mutation.type === 'attributes') { if (activeTheme) swapMascots(mutation.target.parentNode || document); continue; }
      for (const node of mutation.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.tagName === 'STYLE' || node.tagName === 'LINK') sheets = true;
        if (!activeTheme) continue;
        if (node.tagName === 'IMG' || node.tagName === 'LINK') swapMascots(node.parentNode || document);
        else if (node.firstElementChild) swapMascots(node);
      }
    }
    if (sheets) scanSheets();
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'href', 'data-theme'] });
  window.PurpAppTheme = { set(theme) {
    try { if (theme) localStorage.setItem(appThemeKey, theme); else localStorage.removeItem(appThemeKey); } catch { /* sem armazenamento */ }
    applyAppTheme(theme);
  } };
  applyAppTheme((() => { try { return localStorage.getItem(appThemeKey); } catch { return null; } })() || '');
  document.addEventListener('DOMContentLoaded', () => { if (engineOn()) { scanSheets(); if (activeTheme) swapMascots(); } });
  function syncAccount() {
    const token = (() => { try { return localStorage.getItem('authToken'); } catch { return null; } })();
    if (!token || window !== window.top) return;
    fetch('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } })
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        if (!data?.user) return;
        window.PurpAppTheme.set(data.user.appTheme || '');
        window.__purpMe = data.user;
        document.dispatchEvent(new CustomEvent('purp:me', { detail: data.user }));
        if (data.user.presenceStatus) window.purpDesktop?.reportPresence?.(data.user.presenceStatus);
      }).catch(() => {});
    // Atalhos da bandeja do app do Windows.
    window.purpDesktop?.onTrayAction?.(action => {
      if (action.type !== 'presence') return;
      fetch('/api/direct/settings', { method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ presenceStatus: action.value }) }).catch(() => {});
    });
  }

  // Ícones de traço, na cor do texto (seguem o tema e o modo claro).
  const ICONS = {
    chats: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    messages: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
    feed: '<path d="M12 3l1.9 5.8L20 10l-6.1 1.2L12 17l-1.9-5.8L4 10l6.1-1.2z"/><path d="M19 17l.7 2.3L22 20l-2.3.7L19 23l-.7-2.3L16 20l2.3-.7z"/>',
    projections: '<rect x="2" y="4" width="20" height="14" rx="2"/><path d="m10 8 5 3-5 3z"/><path d="M8 21h8"/>',
    events: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    rewards: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.7V17c0 .6-.5 1-1 1.2C7.8 18.8 7 20.2 7 22"/><path d="M14 14.7V17c0 .6.5 1 1 1.2 1.2.6 2 2 2 3.8"/><path d="M18 2H6v7a6 6 0 0 0 12 0z"/>',
    notifications: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    profile: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    more: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    download: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
    admin: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    chevron: '<path d="m9 18 6-6-6-6"/>',
    compose: '<path d="M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6"/><path d="M17.5 3.5a2.1 2.1 0 0 1 3 3L12 15l-4 1 1-4Z"/>',
  };
  const svgIcon = key => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[key]}</svg>`;
  // "mobile" marca o que aparece na barra de baixo do celular (cabem quatro).
  const destinations = [
    { href: '/index.html', label: 'Chats', key: 'chats', mobile: true },
    { href: '/direct.html', label: 'Mensagens', key: 'messages', mobile: true },
    { href: '/feed.html', label: 'Feed', key: 'feed' },
    { href: '/index.html?sala=geral#projections', label: 'Projeções', key: 'projections', mobile: true },
    { href: '/events.html', label: 'Eventos', key: 'events' },
    { href: '/gamification.html', label: 'Recompensas', key: 'rewards' },
    { href: '/notifications.html', label: 'Notificações', key: 'notifications', badge: true },
    { href: '/perfil.html', label: 'Perfil', key: 'profile', mobile: true },
  ];
  const activeKey = () => {
    const path = location.pathname;
    if (path.endsWith('perfil.html') || path.endsWith('editar-perfil.html')) return 'profile';
    if (path.endsWith('gamification.html')) return 'rewards';
    if (path.endsWith('direct.html')) return 'messages';
    if (path.endsWith('feed.html')) return 'feed';
    if (path.endsWith('events.html')) return 'events';
    if (path.endsWith('notifications.html')) return 'notifications';
    if (path.endsWith('index.html') && location.hash === '#projections') return 'projections';
    if (path.endsWith('index.html') || path === '/') return 'chats';
    return '';
  };

  function themeButton(small = false) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `pv-theme-toggle${small ? ' pv-theme-toggle--small' : ''}`;
    button.addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem(storageKey, next); } catch { /* Storage can be unavailable in private mode. */ }
      document.querySelectorAll('.pv-theme-toggle').forEach(syncThemeButton);
      syncBrowserChrome();
    });
    syncThemeButton(button);
    return button;
  }
  function syncThemeButton(button) {
    const light = document.documentElement.dataset.theme === 'light';
    button.setAttribute('aria-label', light ? 'Ativar modo noturno' : 'Ativar modo claro');
    button.title = light ? 'Modo noturno' : 'Modo claro';
    button.innerHTML = `<span aria-hidden="true">${light ? '☾' : '☼'}</span><span class="pv-theme-label">${light ? 'Escuro' : 'Claro'}</span>`;
  }

  function link(destination, mobile = false) {
    const anchor = document.createElement('a');
    anchor.href = destination.href;
    if (destination.key === activeKey()) anchor.setAttribute('aria-current', 'page');
    const icon = document.createElement('span');
    icon.className = mobile ? 'pv-nav-icon' : 'pv-sidebar-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = svgIcon(destination.key);
    if (destination.badge) {
      const badge = document.createElement('span');
      badge.className = 'notification-badge pv-nav-badge hidden';
      badge.textContent = '0';
      icon.append(badge);
      anchor.classList.add('notification-link');
    }
    const label = document.createElement('small');
    label.textContent = destination.label;
    anchor.append(icon, label);
    return anchor;
  }

  // Com a live no mini player, as outras telas abrem num quadro por cima da
  // sala. Esse quadro precisa do menu, senão não dá para ir a lugar nenhum.
  function insideMiniPlayerFrame() {
    try {
      return window.parent.document.getElementById('site-frame')?.contentWindow === window;
    } catch { return false; }
  }

  function init() {
    const path = location.pathname;
    const auth = path.endsWith('/login.html') || path.endsWith('/cadastro.html');
    if (auth) {
      document.querySelector('.auth-card-heading')?.prepend(themeButton());
      return;
    }
    if (window !== window.top && !insideMiniPlayerFrame()) return;
    const policy = path.endsWith('/rules.html') || path.endsWith('/privacy.html');
    if (policy) {
      document.body.prepend(themeButton());
      return;
    }
    document.body.classList.add('pv-shell');
    const sidebar = document.createElement('nav');
    sidebar.className = 'pv-sidebar';
    sidebar.setAttribute('aria-label', 'Navegação principal');
    const brand = document.createElement('a');
    brand.href = '/index.html';
    brand.className = 'pv-sidebar-brand';
    brand.setAttribute('aria-label', 'Purp, início');
    brand.innerHTML = '<span class="pv-logo" aria-hidden="true"></span>';
    sidebar.append(brand);
    destinations.forEach(destination => sidebar.append(link(destination)));
    const spacer = document.createElement('span');
    spacer.className = 'pv-sidebar-spacer';
    sidebar.append(spacer);
    sidebar.append(themeButton(true));
    document.body.prepend(sidebar);

    buildMobileNav();
    if (window.visualViewport) {
      const syncKeyboard = () => document.body.classList.toggle('mobile-keyboard-open',
        window.innerHeight - window.visualViewport.height > 140);
      window.visualViewport.addEventListener('resize', syncKeyboard);
      // Medir na carga obrigava o navegador a montar a página antes da hora: mede no próximo quadro.
      requestAnimationFrame(syncKeyboard);
    }
    const composer = document.querySelector('.app-screen .container-chat');
    if (composer && 'ResizeObserver' in window) {
      const syncComposerHeight = () => composer.closest('.chat-area')?.style.setProperty('--pv-composer-height', `${composer.getBoundingClientRect().height}px`);
      new ResizeObserver(syncComposerHeight).observe(composer);
      syncComposerHeight();
    }
    const header = document.querySelector('.rooms-topbar, .feed-header nav, .events-topbar nav, .game-topbar nav, .dm-brand, .notifications-header, .profile-nav, .page-header, .admin-header nav');
    if (header) header.append(themeButton(true));
    const roomMenu = document.getElementById('room-options-menu');
    if (roomMenu) {
      const toggle = themeButton();
      toggle.setAttribute('role', 'menuitem');
      toggle.classList.add('room-menu-theme');
      const links = roomMenu.querySelector('.room-menu-links');
      if (links) links.before(toggle); else roomMenu.append(toggle);
    }
    window.addEventListener('hashchange', () => {
      document.querySelectorAll('.pv-sidebar a, .pv-mobile-nav a').forEach(anchor => {
        const destination = destinations.find(item => item.href === anchor.getAttribute('href'));
        if (destination?.key === activeKey()) anchor.setAttribute('aria-current', 'page');
        else anchor.removeAttribute('aria-current');
      });
    });
  }
  /* ---------- Celular: barra flutuante (encolhe ao rolar), botão de escrever e painel "Mais" ---------- */
  // As barras antigas de cada página ficam escondidas no celular pelo CSS; esta é a única.
  const destination = key => destinations.find(item => item.key === key);
  const MORE_KEYS = ['projections', 'events', 'rewards', 'profile'];
  let sheet = null;
  function buildMobileNav() {
    const nav = document.createElement('nav');
    nav.className = 'pv-mnav';
    nav.setAttribute('aria-label', 'Navegação principal');
    ['chats', 'messages', 'feed', 'notifications'].forEach(key => nav.append(link(destination(key), true)));
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'pv-mnav-more';
    more.setAttribute('aria-haspopup', 'dialog');
    more.setAttribute('aria-expanded', 'false');
    more.innerHTML = `<span class="pv-nav-icon" aria-hidden="true">${svgIcon('more')}</span><small>Mais</small>`;
    if (MORE_KEYS.includes(activeKey())) more.setAttribute('aria-current', 'page');
    more.addEventListener('click', () => openSheet(more));
    nav.append(more);
    // Ao encolher, fica só o item da tela atual (ou o primeiro, numa tela fora da barra).
    (nav.querySelector('[aria-current="page"]') || nav.firstElementChild).classList.add('pv-mnav-keep');
    const fab = composeButton();
    document.body.append(nav, fab);
    document.body.classList.add('pv-has-mnav');
    const collapse = value => {
      nav.classList.toggle('pv-mnav-collapsed', value);
      document.body.classList.toggle('pv-mnav-is-collapsed', value);
    };
    // Encolhida, tocar na bolinha abre a barra de novo em vez de trocar de tela.
    nav.addEventListener('click', event => {
      if (!nav.classList.contains('pv-mnav-collapsed')) return;
      event.preventDefault();
      event.stopPropagation();
      collapse(false);
    }, true);
    // Encolhe ao rolar para baixo e volta ao rolar para cima (ou perto do topo).
    // As medidas são lidas uma vez por quadro (não a cada evento de rolagem), para não
    // obrigar o navegador a recalcular a página no meio da rolagem.
    const last = new WeakMap();
    let pendingTarget = null;
    const measure = () => {
      const target = pendingTarget; pendingTarget = null;
      if (!target || target.scrollHeight - target.clientHeight < 160) return;
      const y = target.scrollTop;
      const previous = last.has(target) ? last.get(target) : y;
      last.set(target, y);
      const delta = y - previous;
      if (Math.abs(delta) < 6) return;
      collapse(y > 40 && delta > 0);
    };
    document.addEventListener('scroll', event => {
      const target = event.target === document ? document.scrollingElement : event.target;
      if (!(target instanceof Element)) return;
      if (!pendingTarget) requestAnimationFrame(measure);
      pendingTarget = target;
    }, { capture: true, passive: true });
    if (location.hash === '#publicar') setTimeout(() => composeAction().run(), 300);
  }

  // O que o botão de escrever faz em cada tela; fora delas, leva para uma publicação nova no feed.
  function composeAction() {
    const createRoom = document.getElementById('show-create-room');
    if (createRoom && document.body.classList.contains('rooms-mode'))
      return { label: 'Criar chat', run: () => createRoom.click() };
    const createEvent = document.getElementById('events-create-toggle');
    if (createEvent && !createEvent.classList.contains('hidden')) return { label: 'Criar evento', run: () => {
      const form = document.getElementById('events-create-form');
      if (form?.classList.contains('hidden')) createEvent.click();
      form?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      form?.querySelector('input, textarea')?.focus({ preventScroll: true });
    } };
    const people = document.getElementById('dm-search');
    if (people) return { label: 'Nova conversa', run: () => {
      people.scrollIntoView({ behavior: 'smooth', block: 'center' });
      people.focus();
    } };
    const post = document.getElementById('feed-content');
    if (post) return { label: 'Nova publicação', run: () => {
      post.scrollIntoView({ behavior: 'smooth', block: 'center' });
      post.focus({ preventScroll: true });
    } };
    return { label: 'Nova publicação', run: () => { location.href = '/feed.html#publicar'; } };
  }
  function composeButton() {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pv-fab';
    button.innerHTML = svgIcon('compose');
    const sync = () => {
      const { label } = composeAction();
      button.setAttribute('aria-label', label);
      button.title = label;
    };
    button.addEventListener('pointerenter', sync);
    button.addEventListener('focus', sync);
    button.addEventListener('click', () => composeAction().run());
    sync();
    return button;
  }

  function tile(href, key, label) {
    const anchor = document.createElement('a');
    anchor.href = href;
    anchor.className = 'pv-msheet-tile';
    if (key === activeKey()) anchor.setAttribute('aria-current', 'page');
    anchor.innerHTML = `<span aria-hidden="true">${svgIcon(key)}</span>`;
    const text = document.createElement('small');
    text.textContent = label;
    anchor.append(text);
    return anchor;
  }
  function fillAccount(row, user) {
    if (!user) return;
    const face = row.querySelector('.pv-msheet-avatar');
    face.replaceChildren();
    if (user.avatar) { const image = document.createElement('img'); image.src = user.avatar; image.alt = ''; face.append(image); }
    else face.textContent = (user.username || '?').slice(0, 1).toUpperCase();
    row.querySelector('strong').textContent = user.username || 'Meu perfil';
    row.href = `/perfil.html?id=${encodeURIComponent(user.id)}`;
    sheet?.querySelector('.pv-msheet-admin')?.toggleAttribute('hidden', !user.isSiteAdmin);
  }
  function closeSheet() {
    if (!sheet?.classList.contains('open')) return;
    sheet.classList.remove('open');
    sheet.previousElementSibling.classList.remove('open');
    const trigger = document.querySelector('.pv-mnav-more');
    trigger?.setAttribute('aria-expanded', 'false');
    trigger?.focus();
  }
  function openSheet(trigger) {
    if (!sheet) {
      const backdrop = document.createElement('div');
      backdrop.className = 'pv-msheet-backdrop';
      backdrop.addEventListener('click', closeSheet);
      sheet = document.createElement('div');
      sheet.className = 'pv-msheet';
      sheet.setAttribute('role', 'dialog');
      sheet.setAttribute('aria-modal', 'true');
      sheet.setAttribute('aria-label', 'Mais opções');
      const grip = document.createElement('button');
      grip.type = 'button';
      grip.className = 'pv-msheet-grip';
      grip.setAttribute('aria-label', 'Fechar');
      grip.addEventListener('click', closeSheet);
      const account = document.createElement('a');
      account.className = 'pv-msheet-account';
      account.href = '/perfil.html';
      account.innerHTML = `<span class="pv-msheet-avatar" aria-hidden="true"></span><span><strong>Meu perfil</strong><small>Ver e editar o seu perfil</small></span><span class="pv-msheet-chevron" aria-hidden="true">${svgIcon('chevron')}</span>`;
      const grid = document.createElement('div');
      grid.className = 'pv-msheet-grid';
      grid.append(tile(destination('projections').href, 'projections', 'Projeções'), tile('/events.html', 'events', 'Eventos'),
        tile('/gamification.html', 'rewards', 'Recompensas'), tile('/editar-perfil.html', 'edit', 'Editar perfil'));
      // No app instalado não faz sentido oferecer o download.
      if (!window.Capacitor?.isNativePlatform?.() && !window.purpDesktop) grid.append(tile('/downloads.html', 'download', 'Baixar app'));
      const admin = tile('/admin.html', 'admin', 'Administração');
      admin.classList.add('pv-msheet-admin');
      admin.hidden = true;
      grid.append(admin);
      const theme = themeButton();
      theme.classList.add('pv-msheet-theme');
      const legal = document.createElement('p');
      legal.className = 'pv-msheet-legal';
      legal.innerHTML = '<a href="/rules.html">Regras</a><span aria-hidden="true">·</span><a href="/privacy.html">Privacidade</a>';
      sheet.append(grip, account, grid, theme, legal);
      document.body.append(backdrop, sheet);
      fillAccount(account, window.__purpMe);
      document.addEventListener('purp:me', event => fillAccount(account, event.detail));
      document.addEventListener('keydown', event => { if (event.key === 'Escape') closeSheet(); });
      // Arrastar para baixo fecha.
      let startY = null;
      sheet.addEventListener('touchstart', event => { startY = sheet.scrollTop <= 0 ? event.touches[0].clientY : null; }, { passive: true });
      sheet.addEventListener('touchmove', event => {
        if (startY === null) return;
        const drag = Math.max(0, event.touches[0].clientY - startY);
        sheet.style.transform = drag ? `translateY(${drag}px)` : '';
      }, { passive: true });
      sheet.addEventListener('touchend', event => {
        if (startY === null) return;
        const drag = event.changedTouches[0].clientY - startY;
        startY = null;
        sheet.style.transform = '';
        if (drag > 90) closeSheet();
      });
    }
    sheet.previousElementSibling.classList.add('open');
    sheet.classList.add('open');
    trigger.setAttribute('aria-expanded', 'true');
    requestAnimationFrame(() => sheet.querySelector('.pv-msheet-account')?.focus({ preventScroll: true }));
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
  syncAccount();
})();
