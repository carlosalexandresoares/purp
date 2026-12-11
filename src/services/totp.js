// Códigos de 6 dígitos de aplicativos autenticadores (RFC 6238), sem dependências externas.
const crypto = require('crypto');

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buffer) {
  let bits = 0; let value = 0; let output = '';
  for (const byte of buffer) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { output += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) output += ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

function base32Decode(text) {
  const clean = String(text).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0; let value = 0; const bytes = [];
  for (const char of clean) {
    value = (value << 5) | ALPHABET.indexOf(char); bits += 5;
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(bytes);
}

function generateSecret() { return base32Encode(crypto.randomBytes(20)); }

function codeAt(secret, counter) {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const hash = crypto.createHmac('sha1', base32Decode(secret)).update(message).digest();
  const offset = hash[hash.length - 1] & 15;
  const number = (hash.readUInt32BE(offset) & 0x7fffffff) % 1000000;
  return String(number).padStart(6, '0');
}

// Aceita o código atual e o vizinho de cada lado (30 s) para tolerar relógios um pouco fora.
function verify(secret, code, now = Date.now()) {
  if (!secret || typeof code !== 'string' || !/^\d{6}$/.test(code.trim())) return false;
  const counter = Math.floor(now / 30000);
  const expected = Buffer.from(code.trim());
  return [-1, 0, 1].some(step => crypto.timingSafeEqual(Buffer.from(codeAt(secret, counter + step)), expected));
}

function otpauthUrl(secret, account) {
  return `otpauth://totp/${encodeURIComponent(`Purp:${account}`)}?secret=${secret}&issuer=Purp&algorithm=SHA1&digits=6&period=30`;
}

module.exports = { generateSecret, verify, codeAt, otpauthUrl, base32Encode, base32Decode };
