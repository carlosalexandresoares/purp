const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, shell, session, desktopCapturer, dialog } = require('electron');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const proxy = require('http-proxy');
const { createStreaming } = require('./streaming');

const configuredUrl = process.env.PURP_SERVER_URL || 'https://project-dacj.onrender.com';
const backend = new URL(configuredUrl);
if (backend.protocol !== 'https:' && !(backend.protocol === 'http:' &&
  ['localhost', '127.0.0.1'].includes(backend.hostname)))
  throw new Error('PURP_SERVER_URL deve usar HTTPS ou localhost para desenvolvimento.');

const assets = app.isPackaged
  ? path.join(process.resourcesPath, 'public')
  : path.resolve(__dirname, '..', 'public');
const socketClientBundle = path.join(__dirname, 'node_modules', 'socket.io-client', 'dist', 'socket.io.min.js');
const icon = path.join(assets, 'image', 'purp-mascot.png');
const mime = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.json': 'application/json' };
const upstream = proxy.createProxyServer({ target: backend.origin, changeOrigin: true, ws: true, secure: true });
let server;
let mainWindow;
let tray;
let localOrigin;
let quitting = false;
// Atalhos da bandeja: "Não perturbe" silencia avisos; o status muda pela página aberta.
let doNotDisturb = false;
let presence = 'ONLINE';
let lastUpdatePromptAt = 0;

async function checkForUpdates() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    const response = await fetch(new URL('/api/app-updates/windows', backend.origin), {
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return;
    const release = await response.json();
    if (!/^\d+\.\d+\.\d+$/.test(release.version) ||
        !/^https:\/\/github\.com\/carlosalexandresoares\/(chat-amino-2|purp)\/releases\/download\//.test(release.downloadUrl)) return;
    const installed = app.getVersion().split('.').map(Number);
    const available = release.version.split('.').map(Number);
    const newer = available.findIndex((part, index) => part !== installed[index]);
    if (newer < 0 || available[newer] < installed[newer] ||
        Date.now() - lastUpdatePromptAt < 24 * 60 * 60 * 1000) return;
    lastUpdatePromptAt = Date.now();
    const { response: choice } = await dialog.showMessageBox(mainWindow, {
      type: 'info', title: 'Atualização do Purp',
      message: `Purp ${release.version} está disponível.`,
      detail: 'Baixe o instalador e confirme a instalação para receber as novidades.',
      buttons: ['Baixar atualização', 'Mais tarde'], defaultId: 0, cancelId: 1,
    });
    if (choice === 0) await shell.openExternal(release.downloadUrl);
  } catch (error) { console.error('Falha ao verificar atualização:', error.message); }
}

upstream.on('error', (_error, _request, response) => {
  if (response && !response.headersSent) {
    response.writeHead(502, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ message: 'Servidor indisponível. Tente novamente.' }));
  }
});

function localRequest(request) {
  return request.headers.host === new URL(localOrigin).host;
}

async function serve(request, response) {
  if (!localRequest(request)) { response.writeHead(403); response.end(); return; }
  const pathname = new URL(request.url, localOrigin).pathname;
  if (pathname === '/socket.io/socket.io.js') {
    try {
      const contents = await fs.readFile(socketClientBundle);
      response.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8',
        'X-Content-Type-Options': 'nosniff' });
      response.end(contents);
    } catch { response.writeHead(503); response.end(); }
    return;
  }
  if (pathname.startsWith('/api/') || pathname.startsWith('/socket.io/')) {
    upstream.web(request, response); return;
  }
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { response.writeHead(400); response.end(); return; }
  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const file = path.resolve(assets, relative);
  if (!file.startsWith(`${assets}${path.sep}`)) { response.writeHead(403); response.end(); return; }
  try {
    const contents = await fs.readFile(file);
    response.writeHead(200, { 'Content-Type': `${mime[path.extname(file)] || 'application/octet-stream'}; charset=utf-8`,
      'X-Content-Type-Options': 'nosniff' });
    response.end(contents);
  } catch { response.writeHead(404); response.end(); }
}

// Janela própria para escolher tela ou janela, com miniaturas. A caixa de diálogo
// anterior mostrava um botão por janela aberta, sem prévia, e ficava ilegível.
let screenPicker = null;
async function chooseScreenSource() {
  if (screenPicker) { screenPicker.focus(); return null; }
  const sources = await desktopCapturer.getSources({ types: ['screen', 'window'],
    thumbnailSize: { width: 320, height: 180 } });
  if (!sources.length) return null;
  const listed = sources.map((source, index) => ({ index, name: source.name || 'Sem nome',
    screen: source.id.startsWith('screen:'),
    thumbnail: source.thumbnail.isEmpty() ? '' :
      `data:image/jpeg;base64,${source.thumbnail.toJPEG(70).toString('base64')}` }));
  return new Promise(resolve => {
    const picker = new BrowserWindow({ parent: mainWindow, modal: true, width: 780, height: 580,
      minWidth: 460, minHeight: 380, show: false, title: 'Compartilhar tela', icon,
      backgroundColor: '#14182a', minimizable: false, maximizable: false, autoHideMenuBar: true,
      webPreferences: { preload: path.join(__dirname, 'screen-picker-preload.js'), nodeIntegration: false,
        contextIsolation: true, sandbox: true } });
    screenPicker = picker;
    let done = false;
    const finish = value => {
      if (done) return;
      done = true;
      ipcMain.removeHandler('purp:picker-sources');
      ipcMain.removeListener('purp:picker-choice', onChoice);
      screenPicker = null;
      if (!picker.isDestroyed()) picker.destroy();
      resolve(value);
    };
    function onChoice(event, choice) {
      if (event.sender !== picker.webContents) return;
      const source = choice && Number.isInteger(choice.index) ? sources[choice.index] : null;
      finish(source ? { source, audio: choice.audio === true && source.id.startsWith('screen:') } : null);
    }
    ipcMain.handle('purp:picker-sources', event => event.sender === picker.webContents ? listed : []);
    ipcMain.on('purp:picker-choice', onChoice);
    picker.setMenu(null);
    picker.on('closed', () => finish(null));
    picker.once('ready-to-show', () => picker.show());
    picker.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    picker.webContents.on('will-navigate', event => event.preventDefault());
    picker.loadFile(path.join(__dirname, 'screen-picker.html')).catch(() => finish(null));
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180, height: 780, minWidth: 380, minHeight: 540, icon,
    show: process.env.PURP_SMOKE !== '1',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), nodeIntegration: false,
      contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  mainWindow.loadURL(localOrigin);
  if (process.env.PURP_SMOKE === '1') mainWindow.webContents.once('did-finish-load', async () => {
    const result = await mainWindow.webContents.executeJavaScript(`(async () => {
      let apiStatus = 0;
      let socketAssetStatus = 0;
      try { apiStatus = (await fetch('/api/auth/login', { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: '{}' })).status; }
      catch { /* O servidor remoto pode estar indisponível. */ }
      try { const asset = await fetch('/socket.io/socket.io.js');
        socketAssetStatus = asset.status;
      } catch { /* Cliente Socket.IO indisponivel. */ }
      return { loginPage: Boolean(document.querySelector('#login-form')),
        appPage: Boolean(document.querySelector('#app-screen, #rooms-screen')),
        socketClient: typeof io === 'function', webRtc: typeof RTCPeerConnection === 'function',
        capture: Boolean(navigator.mediaDevices?.getDisplayMedia), apiStatus,
        socketAssetStatus };
    })()`);
    const ready = (result.loginPage || (result.appPage && result.socketClient)) &&
      result.webRtc && result.capture && result.apiStatus === 400 && result.socketAssetStatus === 200;
    process.stdout.write(`PURP_SMOKE=${JSON.stringify(result)}\n`);
    if (process.env.PURP_SMOKE_FILE && path.isAbsolute(process.env.PURP_SMOKE_FILE))
      await fs.writeFile(process.env.PURP_SMOKE_FILE, JSON.stringify({ ...result, ready }));
    app.quit();
  });
  mainWindow.on('close', event => {
    if (!quitting) { event.preventDefault(); mainWindow.hide(); }
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try { if (new URL(url).protocol === 'https:') void shell.openExternal(url); } catch { /* URL inválida. */ }
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`${localOrigin}/`) && url !== localOrigin) event.preventDefault();
  });
}

app.whenReady().then(async () => {
  server = http.createServer((request, response) => { void serve(request, response); });
  server.on('upgrade', (request, socket, head) => {
    if (!localRequest(request) || !request.url.startsWith('/socket.io/')) { socket.destroy(); return; }
    upstream.ws(request, socket, head);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  localOrigin = `http://127.0.0.1:${server.address().port}`;
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    let requestingOrigin;
    try { requestingOrigin = new URL(details.requestingUrl).origin; } catch { /* Origem inválida. */ }
    const trusted = contents === mainWindow?.webContents && requestingOrigin === localOrigin;
    callback(Boolean(trusted && ['media', 'display-capture', 'notifications'].includes(permission)));
  });
  session.defaultSession.setPermissionCheckHandler((_contents, permission, origin) => {
    try { return new URL(origin).origin === localOrigin &&
      ['media', 'display-capture', 'notifications'].includes(permission); }
    catch { return false; }
  });
  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    if (request.securityOrigin !== localOrigin || !request.userGesture) { callback(null); return; }
    try {
      const choice = await chooseScreenSource();
      if (!choice) { callback(null); return; }
      callback({ video: choice.source, ...(choice.audio ? { audio: 'loopback' } : {}) });
    } catch { callback(null); }
  });
  createWindow();
  if (process.env.PURP_SMOKE !== '1') {
    setTimeout(() => { void checkForUpdates(); }, 5000).unref();
    setInterval(() => { void checkForUpdates(); }, 6 * 60 * 60 * 1000).unref();
  }
  tray = new Tray(icon);
  tray.setToolTip('Purp');
  buildTrayMenu();
  tray.on('double-click', () => { mainWindow.show(); mainWindow.focus(); });
});

function sendTrayAction(action) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('purp:tray-action', action);
}
function buildTrayMenu() {
  if (!tray) return;
  const statuses = [['ONLINE', 'Online'], ['AWAY', 'Ausente'], ['BUSY', 'Ocupado'], ['INVISIBLE', 'Invisível']];
  tray.setToolTip(doNotDisturb ? 'Purp · Não perturbe' : 'Purp');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir Purp', click: () => { mainWindow.show(); mainWindow.focus(); } },
    { type: 'separator' },
    { label: 'Meu status', submenu: statuses.map(([value, label]) => ({ label, type: 'radio', checked: presence === value,
      click: () => { presence = value; sendTrayAction({ type: 'presence', value }); buildTrayMenu(); } })) },
    { label: 'Não perturbe (silenciar avisos)', type: 'checkbox', checked: doNotDisturb,
      click: item => { doNotDisturb = item.checked; buildTrayMenu(); } },
    { type: 'separator' },
    { label: 'Sair', click: () => { quitting = true; app.quit(); } },
  ]));
}

// A página informa o status atual para a bandeja ficar marcada certo.
ipcMain.on('purp:presence', (event, value) => {
  if (event.sender !== mainWindow?.webContents || !['ONLINE', 'AWAY', 'BUSY', 'INVISIBLE'].includes(value)) return;
  if (presence !== value) { presence = value; buildTrayMenu(); }
});

ipcMain.on('purp:notification', (event, data) => {
  if (event.sender !== mainWindow?.webContents || !event.sender.getURL().startsWith(localOrigin) ||
      !data || typeof data.title !== 'string' || typeof data.body !== 'string' ||
      typeof data.href !== 'string' || !/^\/(?!\/)[^\\\r\n]*$/.test(data.href)) return;
  if (mainWindow.isFocused() || doNotDisturb) return;
  const notice = new Notification({ title: data.title.slice(0, 120), body: data.body.slice(0, 240), icon });
  notice.on('click', () => { mainWindow.show(); mainWindow.focus(); mainWindow.loadURL(`${localOrigin}${data.href}`); });
  notice.show();
});

// Janela da Netflix, Crunchyroll, HBO Max ou Prime Video, comandada só pela página do Purp.
const fromPurp = event => event.sender === mainWindow?.webContents &&
  event.senderFrame === event.sender.mainFrame && event.senderFrame.url.startsWith(`${localOrigin}/`);
const toPurp = (channel, data) => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, data);
};
const streaming = createStreaming({
  profile: path.join(app.getPath('userData'), 'streaming'),
  driver: () => fs.readFile(path.join(assets, 'script', 'streaming-driver.js'), 'utf8'),
  onState: state => toPurp('purp:streaming-state', state),
  onClosed: () => toPurp('purp:streaming-closed'),
});
ipcMain.handle('purp:streaming-open', (event, url) => {
  if (!fromPurp(event)) throw new Error('Pedido recusado.');
  return streaming.open(url);
});
ipcMain.on('purp:streaming-sync', (event, order) => { if (fromPurp(event)) streaming.sync(order); });
ipcMain.on('purp:streaming-focus', event => { if (fromPurp(event)) streaming.focus(); });
ipcMain.on('purp:streaming-close', event => { if (fromPurp(event)) streaming.close(); });

app.on('before-quit', () => { quitting = true; streaming.close(); server?.close(); });
app.on('activate', () => { if (mainWindow) mainWindow.show(); else createWindow(); });
