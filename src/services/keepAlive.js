// O plano gratuito do Render desliga o serviço depois de 15 minutos sem
// requisições de fora. O servidor chama o próprio endereço público a cada
// 10 minutos: a chamada passa pelo roteador do Render e conta como acesso.
// Só liga no Render (RENDER_EXTERNAL_URL é definido por ele) ou com KEEP_ALIVE_URL.
const INTERVAL_MS = 10 * 60 * 1000;

function keepAliveUrl(env = process.env) {
  if (env.KEEP_ALIVE === 'off') return null;
  const base = env.KEEP_ALIVE_URL || env.RENDER_EXTERNAL_URL;
  return base ? `${base.replace(/\/+$/, '')}/healthz` : null;
}

async function ping(url, fetchImpl = fetch) {
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(30000), headers: { 'User-Agent': 'purp-keep-alive' } });
    if (!res.ok) console.warn(`Keep-alive: ${url} respondeu ${res.status}`);
    return res.ok;
  } catch (error) {
    console.warn(`Keep-alive: falha ao chamar ${url}: ${error.message}`);
    return false;
  }
}

function startKeepAlive({ env = process.env, fetchImpl = fetch, intervalMs = INTERVAL_MS } = {}) {
  const url = keepAliveUrl(env);
  if (!url) return null;
  const timer = setInterval(() => void ping(url, fetchImpl), intervalMs);
  timer.unref();
  return timer;
}

module.exports = { keepAliveUrl, ping, startKeepAlive, INTERVAL_MS };
