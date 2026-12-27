const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { validMediaKey, validStreamingKey } = require('../src/services/mediaKey');
const { allowedAddress } = require('../desktop/streaming');

const load = () => import(pathToFileURL(path.join(__dirname, '../public/script/streaming-source.js')).href);
const A = '4f6b4985-2dc9-4ab6-ac79-d60f0860b0ac', B = '1f7b4985-2dc9-4ab6-ac79-d60f0860b0ac';

test('links dos serviços por assinatura viram chaves iguais no cliente e no servidor', async () => {
  const { parseStreamingLink, describeStreaming } = await load();
  const cases = {
    'https://www.netflix.com/watch/80057281?trackId=1': 'netflix:80057281',
    'https://www.netflix.com/br/watch/80057281': 'netflix:80057281',
    'https://www.crunchyroll.com/pt-br/watch/GRDV0019R/titulo': 'crunchyroll:GRDV0019R',
    [`https://play.hbomax.com/video/watch/${A}/${B}`]: `hbo:${A}/${B}`,
    'https://www.primevideo.com/region/na/detail/0KRGHGZCHKS920ZQGY5LBRF7MA/ref=atv_hm': 'prime:0KRGHGZCHKS920ZQGY5LBRF7MA',
    'https://www.primevideo.com/detail/Titulo/0KRGHGZCHKS920ZQGY5LBRF7MA/': 'prime:0KRGHGZCHKS920ZQGY5LBRF7MA',
  };
  for (const [link, key] of Object.entries(cases)) {
    assert.equal(parseStreamingLink(link), key, link);
    assert.ok(validStreamingKey(key), key);
    assert.equal(validMediaKey(key), false, 'a conversa privada não aceita estes serviços');
    // O endereço reaberto a partir da chave leva ao mesmo vídeo e é aceito pelo app do Windows.
    const { url } = describeStreaming(key);
    assert.equal(parseStreamingLink(url), key);
    assert.equal(allowedAddress(url), url);
  }
  for (const bad of ['https://www.netflix.com/browse', 'https://www.netflix.com/title/80057281',
    'https://netflix.com.exemplo.com/watch/80057281', 'https://notnetflix.com/watch/80057281',
    'https://www.primevideo.com/storefront', 'javascript:alert(1)', '', null])
    assert.equal(parseStreamingLink(bad), null, String(bad));
  for (const bad of ['netflix:abc', 'hbo:../..', 'crunchyroll:<img>', 'prime:', 'outro:12345678', 'netflix:80057281\n'])
    assert.equal(validStreamingKey(bad), false, bad);
  for (const bad of ['http://www.netflix.com/', 'https://exemplo.com/', 'https://a@www.netflix.com/',
    'https://www.netflix.com:8443/', 'file:///c:/x', '--flag'])
    assert.equal(allowedAddress(bad), null, bad);
});
