// Entrega a interface com cache longo e seguro.
//
// No início do servidor, calcula uma "versão do deploy" a partir do conteúdo de public/ e reescreve,
// em memória, as referências locais a .js e .css das páginas e dos módulos para `?v=<versão>`.
// Assim, todo arquivo de interface pode ficar guardado no navegador por um ano: um deploy novo muda
// a versão, e as páginas (que nunca ficam em cache sem revalidar) passam a apontar para os endereços novos.
// Cada página também ganha <link rel="modulepreload"> para todos os módulos que ela importa, que
// assim baixam em paralelo em vez de um depois do outro, e regras de pré-busca das páginas do Purp
// quando a pessoa passa o mouse ou encosta o dedo num link.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const YEAR = 'public, max-age=31536000, immutable';
const REVALIDATE = 'no-cache';
const ASSET_EXT = /\.(?:png|jpe?g|gif|webp|svg|ico|woff2?|ttf|mp3|ogg|wav)$/i;
// Arquivos com endereço fixo de propósito (service worker, manifesto) não recebem versão.
const KEEP_URL = /(?:^|\/)(?:sw-[^/]*\.js|manifest\.webmanifest)$/;
const SPECULATION = '<script type="speculationrules">{"prefetch":[{"where":{"and":[{"href_matches":"/*.html*"},'
  + '{"not":{"href_matches":"/admin.html*"}}]},"eagerness":"moderate"}]}</script>';

const sha = data => crypto.createHash('sha256').update(data).digest('hex');

function listFiles(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? listFiles(full, base) : [path.relative(base, full).split(path.sep).join('/')];
  });
}

function createStaticAssets(root, { enabled = true } = {}) {
  const files = listFiles(root).sort();
  const contents = new Map(files.map(file => [file, fs.readFileSync(path.join(root, file))]));
  const version = sha(files.map(file => `${file}:${sha(contents.get(file))}`).join('\n')).slice(0, 12);
  const exists = rel => contents.has(rel);

  // Resolve uma referência ("/script/a.js?v=3", "./b.js", "style/c.css") para o caminho dentro de public/.
  function resolve(ref, fromFile) {
    const clean = ref.split(/[?#]/)[0];
    if (!clean || /^(?:[a-z]+:)?\/\//i.test(clean) || clean.startsWith('data:')) return null;
    const rel = clean.startsWith('/') ? clean.slice(1) : path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), clean));
    return exists(rel) && !KEEP_URL.test(rel) ? rel : null;
  }
  const versioned = (ref, rel) => `${ref.split(/[?#]/)[0]}?v=${version}`;

  // Strings entre aspas que apontam para .js/.css locais: imports, import() e endereços montados no código.
  const JS_REF = /(['"])((?:\.{1,2}\/|\/)[^'"\s?#]+\.(?:js|css))(?:\?v=[\w.-]*)?\1/g;
  const IMPORT_REF = /(?:\bfrom\s*|\bimport\s*\(?\s*)(['"])((?:\.{1,2}\/|\/)[^'"\s?#]+\.js)(?:\?[^'"]*)?\1/g;
  const HTML_REF = /\b(src|href)=(["'])((?!\/\/|[a-z]+:)[^"'\s?#]+\.(?:js|css))(?:\?[^"']*)?\2/gi;

  const jsOut = new Map();
  const staticImports = new Map();
  for (const file of files.filter(name => name.endsWith('.js') && !KEEP_URL.test(name))) {
    const source = contents.get(file).toString('utf8');
    const imports = [];
    for (const match of source.matchAll(IMPORT_REF)) { const rel = resolve(match[2], file); if (rel) imports.push(rel); }
    staticImports.set(file, imports);
    jsOut.set(file, Buffer.from(source.replace(JS_REF, (all, quote, ref) => {
      const rel = resolve(ref, file);
      return rel ? `${quote}${versioned(ref, rel)}${quote}` : all;
    })));
  }

  function moduleGraph(entry) {
    const seen = new Set(); const stack = [entry];
    while (stack.length) for (const dep of staticImports.get(stack.pop()) || []) if (!seen.has(dep)) { seen.add(dep); stack.push(dep); }
    seen.delete(entry);
    return [...seen];
  }

  // @import de outros CSS dentro dos arquivos .css.
  const cssOut = new Map();
  for (const file of files.filter(name => name.endsWith('.css'))) {
    const source = contents.get(file).toString('utf8');
    if (!source.includes('@import')) continue;
    cssOut.set(file, Buffer.from(source.replace(/(@import\s+url\(\s*)(['"]?)([^'")\s?#]+\.css)(?:\?[^'")]*)?\2(\s*\))/g,
      (all, start, quote, ref, end) => { const rel = resolve(ref, file); return rel ? `${start}${quote}${versioned(ref, rel)}${quote}${end}` : all; })));
  }

  const htmlOut = new Map();
  for (const file of files.filter(name => name.endsWith('.html'))) {
    let html = contents.get(file).toString('utf8');
    const entries = [];
    html = html.replace(/<script\b[^>]*\btype=["']module["'][^>]*>/gi, tag => {
      const src = /\bsrc=["']([^"']+)["']/i.exec(tag)?.[1]; const rel = src && resolve(src, file);
      if (rel) entries.push(rel);
      return tag;
    });
    html = html.replace(HTML_REF, (all, attr, quote, ref) => {
      const rel = resolve(ref, file);
      return rel ? `${attr}=${quote}${versioned(ref, rel)}${quote}` : all;
    });
    html = html.replace(JS_REF, (all, quote, ref) => {
      const rel = resolve(ref, file);
      return rel ? `${quote}${versioned(ref, rel)}${quote}` : all;
    });
    const preload = [...new Set(entries.flatMap(moduleGraph))].filter(rel => !entries.includes(rel))
      .map(rel => `<link rel="modulepreload" href="/${rel}?v=${version}">`).join('');
    html = html.replace(/<\/head>/i, `${preload}${SPECULATION}</head>`);
    htmlOut.set(file, Buffer.from(html));
  }

  const etagOf = new Map([...htmlOut, ...jsOut, ...cssOut].map(([file, data]) => [file, `"${sha(data).slice(0, 20)}"`]));

  function send(req, res, file, body, type, cache) {
    const etag = etagOf.get(file);
    res.set({ 'Content-Type': type, 'Cache-Control': cache, ETag: etag });
    if (req.headers['if-none-match'] === etag) return res.status(304).end();
    return req.method === 'HEAD' ? res.end() : res.send(body);
  }

  function middleware(req, res, next) {
    if (!enabled || (req.method !== 'GET' && req.method !== 'HEAD')) return next();
    let rel;
    try { rel = decodeURIComponent(req.path).replace(/^\/+/, ''); } catch { return next(); }
    if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    if (htmlOut.has(rel)) return send(req, res, rel, htmlOut.get(rel), 'text/html; charset=utf-8', REVALIDATE);
    const current = req.query.v === version;
    if (jsOut.has(rel)) return send(req, res, rel, jsOut.get(rel), 'application/javascript; charset=utf-8', current ? YEAR : REVALIDATE);
    if (cssOut.has(rel)) return send(req, res, rel, cssOut.get(rel), 'text/css; charset=utf-8', current ? YEAR : REVALIDATE);
    if (rel.endsWith('.css') && current && exists(rel)) res.set('Cache-Control', YEAR);
    return next();
  }

  // Cabeçalhos dos arquivos que o express.static entrega (CSS, imagens, fontes).
  function setHeaders(res, filePath) {
    if (!enabled || res.getHeader('Cache-Control') === YEAR) return;
    if (ASSET_EXT.test(filePath)) res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
  }

  return { version, middleware, setHeaders, enabled, _html: htmlOut, _js: jsOut };
}

module.exports = { createStaticAssets };
