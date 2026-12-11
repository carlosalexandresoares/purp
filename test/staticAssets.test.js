const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createStaticAssets } = require('../src/services/staticAssets');

function site(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'purp-static-'));
  for (const [name, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), body);
  }
  return root;
}

const FILES = {
  'index.html': '<html><head><link rel="stylesheet" href="/style/a.css?v=2"><script type="module" src="script/main.js?v=9"></script>'
    + '<script src="https://cdn.example.com/x.js"></script></head><body></body></html>',
  'script/main.js': "import { b } from './b.js?v=3';\nimport './c.js';\nconst css = '/style/a.css?v=1';\nnavigator.serviceWorker.register('/sw-notifications.js');\n",
  'script/b.js': "import './c.js?v=7';\nexport const b = 1;\n",
  'script/c.js': 'export default 2;\n',
  'style/a.css': '@import url("./b.css");\nbody{}\n',
  'style/b.css': 'p{}\n',
  'sw-notifications.js': 'self.addEventListener("push", () => {});\n',
};

test('arquivos locais recebem a versão do deploy e um módulo tem sempre o mesmo endereço', () => {
  const assets = createStaticAssets(site(FILES));
  const v = assets.version;
  assert.match(v, /^[a-f0-9]{12}$/);
  const html = assets._html.get('index.html').toString();
  assert.ok(html.includes(`href="/style/a.css?v=${v}"`));
  assert.ok(html.includes(`src="script/main.js?v=${v}"`));
  assert.ok(html.includes('src="https://cdn.example.com/x.js"'), 'endereços externos não mudam');
  assert.ok(html.includes(`<link rel="modulepreload" href="/script/b.js?v=${v}">`));
  assert.ok(html.includes(`<link rel="modulepreload" href="/script/c.js?v=${v}">`));
  assert.ok(html.includes('speculationrules'));
  const main = assets._js.get('script/main.js').toString();
  const b = assets._js.get('script/b.js').toString();
  assert.ok(main.includes(`'./b.js?v=${v}'`) && main.includes(`'./c.js?v=${v}'`) && main.includes(`'/style/a.css?v=${v}'`));
  assert.ok(b.includes(`'./c.js?v=${v}'`), 'c.js tem o mesmo endereço nos dois importadores');
  assert.ok(main.includes("'/sw-notifications.js'"), 'o service worker mantém o endereço fixo');
});

test('a versão muda quando qualquer arquivo muda', () => {
  const first = createStaticAssets(site(FILES)).version;
  const second = createStaticAssets(site({ ...FILES, 'style/b.css': 'p{color:red}\n' })).version;
  assert.notEqual(first, second);
});

test('cabeçalhos: páginas revalidam, arquivos versionados ficam um ano', () => {
  const assets = createStaticAssets(site(FILES));
  const call = (url, query = {}) => {
    const headers = {}; let body = null; let status = 200; let nextCalled = false;
    const res = { set(values) { Object.assign(headers, values); return this; }, status(code) { status = code; return this; },
      send(data) { body = data; return this; }, end() { return this; } };
    assets.middleware({ method: 'GET', path: url, query, headers: {} }, res, () => { nextCalled = true; });
    return { headers, body, status, nextCalled };
  };
  assert.equal(call('/').headers['Cache-Control'], 'no-cache');
  assert.equal(call('/script/main.js', { v: assets.version }).headers['Cache-Control'], 'public, max-age=31536000, immutable');
  assert.equal(call('/script/main.js', { v: 'velha' }).headers['Cache-Control'], 'no-cache');
  assert.equal(call('/style/a.css', { v: assets.version }).headers['Cache-Control'], 'public, max-age=31536000, immutable');
  assert.ok(call('/style/b.css', { v: assets.version }).nextCalled, 'CSS sem @import segue para o express.static');
  const disabled = createStaticAssets(site(FILES), { enabled: false });
  let passed = false; disabled.middleware({ method: 'GET', path: '/', query: {}, headers: {} }, {}, () => { passed = true; });
  assert.ok(passed, 'desligado, não interfere');
});
