// Janela dos serviços por assinatura no Windows.
//
// O Electron não traz o módulo de vídeo protegido (Widevine), então Netflix e companhia não tocam
// dentro dele. O Chrome toca (ou o Edge, que já vem no Windows, se não houver Chrome): ele é aberto numa janela só do serviço, com um
// perfil separado do navegador da pessoa (o login fica salvo nesse perfil). O Purp fala com essa
// janela pela porta de depuração local só para ler e comandar o player (ver streaming-driver.js).
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const net = require('node:net');
const path = require('node:path');

const DOMAINS = ['netflix.com', 'crunchyroll.com', 'hbomax.com', 'max.com', 'primevideo.com'];
const BINDING = 'purpStreamBinding';

function allowedAddress(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.port &&
      DOMAINS.some(domain => url.hostname === domain || url.hostname.endsWith(`.${domain}`)) ? url.href : null;
  } catch { return null; }
}

async function findBrowser() {
  const roots = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  for (const relative of ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe'])
    for (const root of roots) {
      const file = path.join(root, relative);
      try { await fs.access(file); return file; } catch { /* Não está instalado aqui. */ }
    }
  return null;
}

const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer();
  probe.once('error', reject);
  probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

function createStreaming({ profile, driver, onState, onClosed }) {
  let browser = null; // { socket, pending, nextId, sessions, page, targets }
  let opening = null;
  let order = { role: 'idle' };

  function command(link, method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      if (link.socket.readyState !== WebSocket.OPEN) { reject(new Error('Janela fechada.')); return; }
      const id = link.nextId++;
      link.pending.set(id, { resolve, reject });
      link.socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  const quiet = promise => { promise.catch(() => {}); };
  const attachChildren = (link, sessionId) => command(link, 'Target.setAutoAttach',
    { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, sessionId);

  function deliver(link, sessionId) {
    quiet(command(link, 'Runtime.evaluate',
      { expression: `window.__purpStream?.receive(${JSON.stringify(order)})` }, sessionId));
  }

  // Cada página ou quadro novo espera aqui até receber o driver, antes de carregar.
  function prepare(link, { sessionId, targetInfo }) {
    if (['page', 'iframe'].includes(targetInfo.type)) {
      link.sessions.set(sessionId, targetInfo);
      if (targetInfo.type === 'page' && !link.page) {
        link.page = { sessionId, targetId: targetInfo.targetId };
        link.ready();
      }
      quiet(command(link, 'Page.enable', {}, sessionId));
      quiet(command(link, 'Runtime.enable', {}, sessionId));
      quiet(command(link, 'Runtime.addBinding', { name: BINDING }, sessionId));
      quiet(command(link, 'Page.addScriptToEvaluateOnNewDocument', { source: link.source }, sessionId));
      quiet(command(link, 'Runtime.evaluate', { expression: link.source }, sessionId));
      quiet(attachChildren(link, sessionId));
    }
    quiet(command(link, 'Runtime.runIfWaitingForDebugger', {}, sessionId));
  }

  function finish(link) {
    if (link.finished) return;
    link.finished = true;
    for (const { reject } of link.pending.values()) reject(new Error('Janela fechada.'));
    link.pending.clear();
    if (browser === link) { browser = null; order = { role: 'idle' }; onClosed(); }
  }

  function receive(link, text) {
    const message = JSON.parse(text);
    if (message.id) {
      const waiting = link.pending.get(message.id);
      link.pending.delete(message.id);
      if (message.error) waiting?.reject(new Error(message.error.message)); else waiting?.resolve(message.result);
      return;
    }
    const { method, params, sessionId } = message;
    if (method === 'Target.attachedToTarget') prepare(link, params);
    else if (method === 'Target.detachedFromTarget') {
      link.sessions.delete(params.sessionId);
      // A pessoa fechou a janela do serviço.
      if (params.sessionId === link.page?.sessionId) shut(link);
    } else if (method === 'Runtime.bindingCalled' && params.name === BINDING && link === browser) {
      try {
        const state = JSON.parse(params.payload);
        // Janelas extras (ex.: login) não respondem pelo vídeo.
        const info = link.sessions.get(sessionId);
        if (!info || (info.type === 'page' && sessionId !== link.page?.sessionId)) return;
        onState({ ...state, frame: `${sessionId}:${params.executionContextId}` });
      } catch { /* Mensagem inválida. */ }
    }
  }

  function shut(link) {
    quiet(command(link, 'Browser.close'));
    finish(link);
    setTimeout(() => { try { link.socket.close(); } catch { /* Já fechou. */ } }, 1500).unref?.();
  }

  async function endpoint(port) {
    const response = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1000) });
    return (await response.json()).webSocketDebuggerUrl;
  }

  async function launch(url) {
    const program = await findBrowser();
    if (!program) throw new Error('Instale o Google Chrome ou o Microsoft Edge para usar este serviço.');
    const source = await driver();
    const port = await freePort();
    await fs.mkdir(profile, { recursive: true });
    const child = spawn(program, [`--app=${url}`, `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`,
      '--no-first-run', '--no-default-browser-check', '--disable-background-mode', '--window-size=1120,700',
      '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'], { stdio: 'ignore' });
    let failed = null;
    child.once('error', error => { failed = error; });
    child.unref();
    let address;
    for (let attempt = 0; attempt < 100 && !address; attempt++) {
      if (failed) throw new Error('Não foi possível abrir o navegador.');
      try { address = await endpoint(port); } catch { await wait(200); }
      // Uma janela que sobrou de antes recebe o pedido no lugar da nova: usa a porta dela.
      if (!address && attempt > 10 && child.exitCode !== null) {
        try {
          const old = Number((await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]);
          if (Number.isInteger(old) && old > 0) address = await endpoint(old);
        } catch { /* Ainda não respondeu. */ }
      }
    }
    if (!address) throw new Error('A janela do serviço não respondeu. Feche-a e tente de novo.');
    const socket = new WebSocket(address);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', () => reject(new Error('A janela do serviço não respondeu.')), { once: true });
    });
    const link = { socket, source, pending: new Map(), nextId: 1, sessions: new Map(), page: null, finished: false };
    const pageReady = new Promise(resolve => { link.ready = resolve; });
    socket.addEventListener('message', event => {
      try { receive(link, event.data); } catch (error) { console.error('Mensagem inesperada do navegador:', error.message); }
    });
    socket.addEventListener('close', () => finish(link));
    browser = link;
    await attachChildren(link);
    await Promise.race([pageReady, wait(10000)]);
    if (!link.page) { shut(link); throw new Error('A janela do serviço não abriu.'); }
    return link;
  }

  return {
    async open(value) {
      const url = allowedAddress(value);
      if (!url) throw new Error('Endereço não permitido.');
      if (opening) await opening.catch(() => {});
      if (!browser) {
        opening = launch(url);
        try { await opening; } finally { opening = null; }
        return;
      }
      await command(browser, 'Page.navigate', { url }, browser.page.sessionId);
      this.focus();
    },
    sync(next) {
      order = ['host', 'viewer'].includes(next?.role) ? next : { role: 'idle' };
      if (browser) for (const sessionId of browser.sessions.keys()) deliver(browser, sessionId);
    },
    focus() { if (browser?.page) quiet(command(browser, 'Page.bringToFront', {}, browser.page.sessionId)); },
    close() { if (browser) shut(browser); },
  };
}

module.exports = { createStreaming, allowedAddress };
