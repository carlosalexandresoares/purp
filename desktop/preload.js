const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('purpDesktop', Object.freeze({
  notify(notification) {
    if (!notification || typeof notification !== 'object') return;
    ipcRenderer.send('purp:notification', {
      title: String(notification.title || 'Purp').slice(0, 120),
      body: String(notification.body || '').slice(0, 240),
      href: typeof notification.href === 'string' && /^\/(?!\/)[^\\\r\n]*$/.test(notification.href)
        ? notification.href.slice(0, 500) : '/notifications.html',
    });
  },
  // Ações escolhidas no menu da bandeja (ex.: mudar o status).
  onTrayAction(callback) {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('purp:tray-action', (_event, action) => {
      if (action && typeof action === 'object' && typeof action.type === 'string') callback({ type: action.type, value: String(action.value || '') });
    });
  },
  // Netflix, Crunchyroll, HBO Max e Prime Video numa janela própria (ver streaming.js).
  streaming: Object.freeze({
    open: url => ipcRenderer.invoke('purp:streaming-open', String(url)),
    sync: order => ipcRenderer.send('purp:streaming-sync', { role: String(order?.role || 'idle'),
      playing: order?.playing === true, time: Number(order?.time) || 0 }),
    expand: () => ipcRenderer.send('purp:streaming-focus'),
    close: () => ipcRenderer.send('purp:streaming-close'),
    onState: callback => { ipcRenderer.on('purp:streaming-state', (_event, state) => callback(state)); },
    onClosed: callback => { ipcRenderer.on('purp:streaming-closed', () => callback()); },
  }),
  reportPresence(value) {
    if (['ONLINE', 'AWAY', 'BUSY', 'INVISIBLE'].includes(value)) ipcRenderer.send('purp:presence', value);
  },
}));
