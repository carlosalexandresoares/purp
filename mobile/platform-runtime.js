(() => {
  const backend = __PURP_SERVER_ORIGIN__;
  const originalFetch = window.fetch.bind(window);
  window.fetch = (input, options) => {
    const url = typeof input === 'string' || input instanceof URL ? String(input) : input?.url;
    if (url && new URL(url, location.origin).pathname.startsWith('/api/') &&
        new URL(url, location.origin).origin === location.origin) {
      const remote = backend + new URL(url, location.origin).pathname + new URL(url, location.origin).search;
      return originalFetch(input instanceof Request ? new Request(remote, input) : remote, options);
    }
    return originalFetch(input, options);
  };
  // Envios com barra de progresso (fotos na sala e no privado) usam XMLHttpRequest, que o fetch acima não cobre.
  if (typeof XMLHttpRequest === 'function') {
    const originalOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function open(method, url, ...rest) {
      try {
        const target = new URL(String(url), location.origin);
        if (target.origin === location.origin && target.pathname.startsWith('/api/'))
          url = backend + target.pathname + target.search;
      } catch { /* endereço inválido: o navegador trata */ }
      return originalOpen.call(this, method, url, ...rest);
    };
  }
  const routeMedia = node => {
    if (!node || !['IMG', 'AUDIO', 'VIDEO', 'SOURCE', 'A'].includes(node.tagName)) return;
    for (const name of ['src', 'href']) {
      const value = node.getAttribute(name);
      if (value?.startsWith('/api/')) node.setAttribute(name, backend + value);
    }
  };
  // Imagens aplicadas como fundo pelo estilo (banner do perfil, capa de salas e
  // eventos, papel de parede do chat): url("/api/...") apontaria para o próprio app.
  const apiInStyle = /url\(\s*(["']?)\/api\//g;
  const routeStyle = node => {
    const style = node?.getAttribute?.('style');
    if (!style || !style.includes('/api/')) return;
    const routed = style.replace(apiInStyle, (_, quote) => `url(${quote}${backend}/api/`);
    if (routed !== style) node.setAttribute('style', routed);
  };
  const routeAll = root => {
    root.querySelectorAll?.('[src^="/api/"], [href^="/api/"]').forEach(routeMedia);
    root.querySelectorAll?.('[style*="/api/"]').forEach(routeStyle);
  };
  new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'attributes') {
        if (record.attributeName === 'style') routeStyle(record.target);
        else routeMedia(record.target);
      }
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        routeMedia(node);
        routeStyle(node);
        routeAll(node);
      }
    }
  }).observe(document, { childList: true, subtree: true, attributes: true,
    attributeFilter: ['src', 'href', 'style'] });
  document.addEventListener('DOMContentLoaded', () => routeAll(document));
  const wrapSocket = value => {
    if (typeof value !== 'function' || value.__purpWrapped) return value;
    const wrapped = (...args) => typeof args[0] === 'string'
      ? value(...args) : value(backend, args[0]);
    Object.assign(wrapped, value);
    wrapped.__purpWrapped = true;
    return wrapped;
  };
  let socketFactory = wrapSocket(window.io);
  Object.defineProperty(window, 'io', {
    configurable: true,
    enumerable: true,
    get: () => socketFactory,
    set: value => { socketFactory = wrapSocket(value); }
  });
})();
