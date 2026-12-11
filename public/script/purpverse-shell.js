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
    const extras = document.createElement('link'); extras.rel = 'stylesheet'; extras.href = '/style/purp-extras.css?v=1';
    extras.dataset.purpExtras = '1'; document.head.append(extras);
  }

  // Tema do app comprado na loja: aplicado antes de desenhar a página e sincronizado com a conta.
  const appThemeKey = 'purp-app-theme';
  const APP_THEMES = ['sakura', 'ocean', 'forest', 'sunset', 'midnight-gold'];
  function applyAppTheme(theme) {
    if (APP_THEMES.includes(theme)) document.documentElement.dataset.appTheme = theme;
    else delete document.documentElement.dataset.appTheme;
  }
  window.PurpAppTheme = { set(theme) {
    try { if (theme) localStorage.setItem(appThemeKey, theme); else localStorage.removeItem(appThemeKey); } catch { /* sem armazenamento */ }
    applyAppTheme(theme);
  } };
  applyAppTheme((() => { try { return localStorage.getItem(appThemeKey); } catch { return null; } })());
  function syncAccount() {
    const token = (() => { try { return localStorage.getItem('authToken'); } catch { return null; } })();
    if (!token || window !== window.top) return;
    fetch('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } })
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        if (!data?.user) return;
        window.PurpAppTheme.set(data.user.appTheme || '');
        if (data.user.presenceStatus) window.purpDesktop?.reportPresence?.(data.user.presenceStatus);
      }).catch(() => {});
    // Atalhos da bandeja do app do Windows.
    window.purpDesktop?.onTrayAction?.(action => {
      if (action.type !== 'presence') return;
      fetch('/api/direct/settings', { method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ presenceStatus: action.value }) }).catch(() => {});
    });
  }

  const destinations = [
    { href: '/index.html', icon: '▤', label: 'Chats', key: 'chats' },
    { href: '/index.html#communities', icon: '◎', label: 'Comunidades', key: 'communities' },
    { href: '/index.html?sala=geral#projections', icon: '▣', label: 'Projeções', key: 'projections' },
    { href: '/perfil.html', icon: '◉', label: 'Perfil', key: 'profile' },
  ];
  const activeKey = () => {
    const path = location.pathname;
    if (path.endsWith('perfil.html') || path.endsWith('editar-perfil.html') || path.endsWith('gamification.html')) return 'profile';
    if (path.endsWith('index.html') && location.hash === '#communities') return 'communities';
    if (path.endsWith('index.html') && location.hash === '#projections') return 'projections';
    if (path.endsWith('index.html') || path.endsWith('direct.html')) return 'chats';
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
    icon.className = mobile ? '' : 'pv-sidebar-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = destination.icon;
    const label = document.createElement('small');
    label.textContent = destination.label;
    anchor.append(icon, label);
    return anchor;
  }

  function init() {
    const path = location.pathname;
    const auth = path.endsWith('/login.html') || path.endsWith('/cadastro.html');
    if (auth) {
      document.querySelector('.auth-card-heading')?.prepend(themeButton());
      return;
    }
    if (window !== window.top || path.endsWith('/pip-host.html')) return;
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
    const feed = document.createElement('a');
    feed.href = '/feed.html';
    feed.innerHTML = '<span class="pv-sidebar-icon" aria-hidden="true">✦</span><small>Feed</small>';
    if (path.endsWith('/feed.html')) feed.setAttribute('aria-current', 'page');
    sidebar.append(feed, themeButton(true));
    document.body.prepend(sidebar);

    const existingNav = document.querySelector('.mobile-bottom-nav, .dm-bottom-nav, .notification-bottom-nav');
    if (!existingNav) {
      const mobile = document.createElement('nav');
      mobile.className = 'pv-mobile-nav';
      mobile.setAttribute('aria-label', 'Navegação principal');
      destinations.forEach(destination => mobile.append(link(destination, true)));
      document.body.append(mobile);
      document.body.classList.add('pv-extra-nav');
    }
    if (window.visualViewport) {
      const syncKeyboard = () => document.body.classList.toggle('mobile-keyboard-open',
        window.innerHeight - window.visualViewport.height > 140);
      window.visualViewport.addEventListener('resize', syncKeyboard);
      syncKeyboard();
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
      roomMenu.append(toggle);
    }
    window.addEventListener('hashchange', () => {
      document.querySelectorAll('.pv-sidebar a, .pv-mobile-nav a').forEach(anchor => {
        const destination = destinations.find(item => item.href === anchor.getAttribute('href'));
        if (destination?.key === activeKey()) anchor.setAttribute('aria-current', 'page');
        else anchor.removeAttribute('aria-current');
      });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
  syncAccount();
})();
