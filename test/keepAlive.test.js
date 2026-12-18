const test = require('node:test');
const assert = require('node:assert/strict');
const { keepAliveUrl, ping, startKeepAlive } = require('../src/services/keepAlive');

test('keep-alive usa o endereço público do Render', () => {
  assert.equal(keepAliveUrl({ RENDER_EXTERNAL_URL: 'https://purp.onrender.com/' }), 'https://purp.onrender.com/healthz');
  assert.equal(keepAliveUrl({ RENDER_EXTERNAL_URL: 'https://a.com', KEEP_ALIVE_URL: 'https://b.com' }), 'https://b.com/healthz');
});

test('keep-alive fica desligado fora do Render ou com KEEP_ALIVE=off', () => {
  assert.equal(keepAliveUrl({}), null);
  assert.equal(keepAliveUrl({ RENDER_EXTERNAL_URL: 'https://a.com', KEEP_ALIVE: 'off' }), null);
  assert.equal(startKeepAlive({ env: {} }), null);
});

test('ping chama o healthz periodicamente e não derruba o servidor se falhar', async () => {
  const calls = [];
  const fetchImpl = async url => { calls.push(url); if (calls.length === 1) throw new Error('rede'); return { ok: true }; };
  assert.equal(await ping('https://a.com/healthz', fetchImpl), false);
  const timer = startKeepAlive({ env: { RENDER_EXTERNAL_URL: 'https://a.com' }, fetchImpl, intervalMs: 5 });
  await new Promise(resolve => setTimeout(resolve, 30));
  clearInterval(timer);
  assert.ok(calls.length >= 2);
  assert.ok(calls.every(url => url === 'https://a.com/healthz'));
});
