(() => {
  const token = localStorage.getItem('authToken');
  let timer;
  let unread = 0;

  async function refresh() {
    if (!token) return;
    try {
      const response = await fetch('/api/notifications/unread-count', { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) return;
      const { unreadCount } = await response.json();
      unread = Number(unreadCount) || 0;
      document.querySelectorAll('.notification-badge').forEach(badge => {
        badge.textContent = unread > 99 ? '99+' : String(unread);
        badge.classList.toggle('hidden', !unread);
      });
      showCount(unread);
    } catch { /* O sino mantém o último estado se a rede cair. */ }
  }
  function scheduleRefresh() { clearTimeout(timer); timer = setTimeout(refresh, 120); }

  // Título da aba com "(N)" na frente, mantido mesmo quando a página troca o título.
  const prefix = /^\(\d+\+?\) /;
  function applyTitle() {
    const base = document.title.replace(prefix, '');
    const wanted = unread ? `(${unread > 99 ? '99+' : unread}) ${base}` : base;
    if (document.title !== wanted) document.title = wanted;
  }
  function watchTitle() {
    let title = document.querySelector('title');
    if (!title) { title = document.createElement('title'); document.head.append(title); }
    new MutationObserver(applyTitle).observe(title, { childList: true, characterData: true, subtree: true });
  }

  // Ícone da aba com a bolinha vermelha e o número de não lidas.
  // Ícone pequeno (64 px): desenhar o número em cima da imagem de 512 px custava ~150 ms por tela.
  const FAVICON_URL = '/image/purp-mascot-64.png';
  let faviconBase = null;
  let faviconShown = -1;
  function iconLink() {
    let link = document.querySelector('link[rel="icon"]');
    if (!link) { link = Object.assign(document.createElement('link'), { rel: 'icon' }); document.head.append(link); }
    return link;
  }
  function setFaviconBadge(count) {
    if (count === faviconShown) return;
    faviconShown = count;
    // O ícone do app instalado também mostra o número, onde o sistema permitir.
    if ('setAppBadge' in navigator) (count ? navigator.setAppBadge(count) : navigator.clearAppBadge()).catch(() => {});
    // Nos apps (Android e Windows) não há aba com ícone: desenhar o número só gastaria tempo.
    if (window.Capacitor?.isNativePlatform?.() || window.purpDesktop) return;
    const link = iconLink();
    if (!count) { link.type = 'image/png'; link.href = FAVICON_URL; return; }
    const draw = () => {
      if (faviconShown !== count) return; // chegou outra atualização enquanto a imagem carregava
      const size = 64;
      const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
      const ctx = canvas.getContext('2d');
      ctx.drawImage(faviconBase, 0, 0, size, size);
      const text = count > 99 ? '99+' : String(count);
      ctx.font = `bold ${text.length > 2 ? 26 : 34}px Arial, sans-serif`;
      const h = 40;
      const w = Math.max(h, ctx.measureText(text).width + 16);
      const x = size - w;
      ctx.fillStyle = '#e5383b';
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, 0, w, h, h / 2); else ctx.rect(x, 0, w, h);
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x + w / 2, h / 2 + 2);
      link.type = 'image/png';
      link.href = canvas.toDataURL('image/png');
    };
    const later = () => (window.requestIdleCallback || setTimeout)(draw);
    if (faviconBase?.complete && faviconBase.naturalWidth) return later();
    if (!faviconBase) { faviconBase = new Image(); faviconBase.src = FAVICON_URL; }
    faviconBase.addEventListener('load', later, { once: true });
  }
  function showCount(count) { applyTitle(); setFaviconBadge(count); }

  // A página de mensagens privadas e a sala aberta já tocam o som das próprias mensagens.
  function handledByPage(notification) {
    let target;
    try { target = new URL(notification.href || '/', location.origin); } catch { return false; }
    if (notification.category === 'DIRECT' && location.pathname === '/direct.html') return true;
    const room = new URLSearchParams(location.search).get('sala');
    return notification.category === 'CHAT' && Boolean(room) && target.searchParams.get('sala') === room;
  }
  function playSound() {
    import('/script/chat-sound.js?v=2').then(sound => sound.playSound()).catch(() => {});
  }

  // Aviso na tela quando a janela não está em foco (como no Chat-Ruvolo).
  function showDesktopNotice(notification) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const href = typeof notification.href === 'string' && /^\/(?!\/)/.test(notification.href) ? notification.href : '/notifications.html';
    try {
      // Mesma etiqueta do Web Push: se o aviso também vier pelo push, um substitui o outro.
      const notice = new Notification(String(notification.title || 'Purp').slice(0, 120), {
        body: String(notification.body || '').slice(0, 240), icon: FAVICON_URL,
        tag: notification.id ? `chat-amino-${notification.id}` : undefined,
      });
      notice.onclick = () => { window.focus(); location.href = href; notice.close(); };
    } catch { /* alguns navegadores móveis não aceitam o construtor */ }
  }

  function onNotification(notification) {
    if (!notification || typeof notification !== 'object') return;
    const focused = document.visibilityState === 'visible' && document.hasFocus();
    if (!handledByPage(notification) || !focused) playSound();
    // No app Windows, o processo principal decide (só avisa com a janela fora de foco).
    if (window.purpDesktop) window.purpDesktop.notify(notification);
    else if (!focused) showDesktopNotice(notification);
  }

  function attachSocket(socket) {
    if (!socket) return;
    for (const event of ['connect', 'notification', 'notification-read', 'notifications-read-all', 'notification-deleted'])
      socket.on(event, scheduleRefresh);
    socket.on('notification', onNotification);
  }
  window.ChatNotificationBadge = { attachSocket, refresh: scheduleRefresh };
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', event => {
    if (event.data?.type === 'notifications-updated') scheduleRefresh();
  });
  const start = () => { watchTitle(); refresh(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
