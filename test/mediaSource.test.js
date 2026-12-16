const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { validMediaKey } = require('../src/services/mediaKey');

const load = () => import(pathToFileURL(path.join(__dirname, '../public/script/media-source.js')).href);

test('links de YouTube e Twitch viram fontes válidas', async () => {
  const { parseMediaLink, validMediaKey: clientValid, describeMedia, mediaTitle } = await load();
  const cases = {
    'https://www.youtube.com/watch?v=M7lc1UVf-VE&t=10': 'M7lc1UVf-VE',
    'youtu.be/M7lc1UVf-VE': 'M7lc1UVf-VE',
    'https://www.youtube.com/live/4t4AQ15yj1M?si=abc': '4t4AQ15yj1M',
    'https://m.youtube.com/shorts/M7lc1UVf-VE': 'M7lc1UVf-VE',
    'https://www.twitch.tv/Gaules': 'twitch:gaules',
    'twitch.tv/gaules': 'twitch:gaules',
    'https://m.twitch.tv/gaules/': 'twitch:gaules',
    'https://www.twitch.tv/videos/2345678901': 'twitchvod:2345678901',
    'https://www.twitch.tv/gaules/video/2345678901': 'twitchvod:2345678901',
    'https://player.twitch.tv/?channel=gaules&parent=x': 'twitch:gaules',
  };
  for (const [link, key] of Object.entries(cases)) {
    assert.equal(parseMediaLink(link), key, link);
    assert.ok(clientValid(key) && validMediaKey(key), key);
  }
  for (const bad of ['https://www.twitch.tv/directory', 'https://www.twitch.tv/gaules/clip/abc',
    'https://example.com/watch?v=M7lc1UVf-VE', 'javascript:alert(1)', 'twitch:"><img>', ''])
    assert.equal(parseMediaLink(bad), null, bad);
  for (const bad of ['twitch:Gaules', 'twitch:a', 'twitchvod:abc', 'M7lc1UVf-V', '<script>'])
    assert.equal(validMediaKey(bad), false, bad);
  assert.deepEqual(describeMedia('twitch:gaules'), { kind: 'twitch', id: 'gaules', live: true });
  assert.equal(mediaTitle('twitch:gaules', 'x'), 'Twitch: gaules (ao vivo)');
  assert.equal(mediaTitle('M7lc1UVf-VE', 'Vídeo 2'), 'Vídeo 2');
});
