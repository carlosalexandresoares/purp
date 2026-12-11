const test = require('node:test');
const assert = require('node:assert/strict');
const totp = require('../src/services/totp');
const roomRules = require('../src/services/roomRules');
const chatGames = require('../src/services/chatGames');
const { describeDevice } = require('../src/services/sessions');

// Vetor de teste da RFC 6238 (segredo ASCII "12345678901234567890", T = 59 s).
const RFC_SECRET = totp.base32Encode(Buffer.from('12345678901234567890'));

test('totp segue a RFC 6238 e tolera um passo de relógio', () => {
  assert.equal(RFC_SECRET, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.equal(totp.codeAt(RFC_SECRET, 1), '287082');
  assert.equal(totp.verify(RFC_SECRET, '287082', 59000), true);
  assert.equal(totp.verify(RFC_SECRET, '287082', 59000 + 30000), true);
  assert.equal(totp.verify(RFC_SECRET, '287082', 59000 + 90000), false);
  assert.equal(totp.verify(RFC_SECRET, '12345', 59000), false);
  assert.equal(totp.verify(RFC_SECRET, 'abcdef', 59000), false);
  assert.equal(totp.verify('', '287082', 59000), false);
});

test('totp gera segredos base32 e link otpauth', () => {
  const secret = totp.generateSecret();
  assert.match(secret, /^[A-Z2-7]{32}$/);
  assert.deepEqual(totp.base32Decode(totp.base32Encode(Buffer.from('purp'))), Buffer.from('purp'));
  assert.match(totp.otpauthUrl(secret, 'ana'), /^otpauth:\/\/totp\/Purp%3Aana\?secret=[A-Z2-7]+&issuer=Purp/);
});

test('palavras bloqueadas ignoram acentos e só pegam palavras inteiras', () => {
  const words = roomRules.parseWords('Feio, chato;\nfeio\n  ').map(roomRules.normalize);
  assert.deepEqual(words, ['feio', 'chato']);
  assert.equal(roomRules.containsBlocked(words, 'Que FÉIO isso'), 'feio');
  assert.equal(roomRules.containsBlocked(words, 'muito chato!'), 'chato');
  assert.equal(roomRules.containsBlocked(words, 'chatonildo e feioso'), null);
  assert.equal(roomRules.containsBlocked([], 'feio'), null);
  assert.equal(roomRules.parseWords(Array.from({ length: 150 }, (_, i) => `p${i}`).join(',')).length, 100);
});

test('minijogos respondem aos comandos e ignoram texto comum', () => {
  assert.equal(chatGames.run('olá pessoal', 'ana'), null);
  assert.equal(chatGames.run('/inexistente', 'ana'), null);
  assert.ok(chatGames.run('/ajuda', 'ana').help);
  assert.match(chatGames.run('/dado 20', 'ana').content, /^🎲 ana rolou um dado de 20 lados e tirou ([1-9]|1\d|20)\.$/);
  assert.ok(chatGames.run('/dado 1', 'ana').error);
  assert.match(chatGames.run('/moeda', 'ana').content, /cara|coroa/);
  assert.match(chatGames.run('/sortear pizza, sushi', 'ana').content, /pizza|sushi/);
  assert.ok(chatGames.run('/sortear só uma', 'ana').error);
  assert.match(chatGames.run('/ppt Pedra', 'ana').content, /Empate|venceu/);
  assert.ok(chatGames.run('/ppt lagarto', 'ana').error);
  const number = chatGames.run('/número 5 7', 'ana').content;
  assert.match(number, /entre 5 e 7: [567]$/);
  assert.ok(chatGames.run('/numero 9 3', 'ana').error);
  assert.ok(chatGames.run('/bola8', 'ana').error);
});

test('sessões descrevem o aparelho de forma legível', () => {
  assert.equal(describeDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36 Edg/120'), 'Edge · Windows');
  assert.equal(describeDevice('Mozilla/5.0 (Windows NT 10.0) PurpDesktop/0.1.20 Electron/30 Chrome/124'), 'App Windows · Windows');
  assert.equal(describeDevice('Mozilla/5.0 (Linux; Android 14; wv) Chrome/120 Mobile Safari/537.36'), 'App Android · Android');
  assert.equal(describeDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1'), 'Safari · iPhone/iPad');
  assert.equal(describeDevice(''), 'Navegador · Dispositivo');
});
