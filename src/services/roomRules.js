// Regras de envio definidas pela administração de cada sala: modo lento e palavras bloqueadas.
// Donos, coadmins e administradores do site não ficam sujeitos a elas.
const prisma = require('../database/prisma');

const SLOW_MODE_OPTIONS = [0, 5, 10, 30, 60, 300];
const CACHE_MS = 30000;
const cache = new Map();
const lastSent = new Map();

const normalize = text => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function parseWords(text) {
  return [...new Set(String(text || '').split(/[\n,;]+/).map(word => word.trim().toLowerCase()).filter(Boolean)
    .map(word => word.slice(0, 40)))].slice(0, 100);
}

async function load(roomId) {
  const cached = cache.get(roomId);
  if (cached && cached.until > Date.now()) return cached.rules;
  const room = await prisma.room.findUnique({ where: { id: roomId }, select: { slowModeSeconds: true, blockedWords: true } });
  const rules = { slowModeSeconds: room?.slowModeSeconds || 0, words: parseWords(room?.blockedWords).map(normalize) };
  cache.set(roomId, { rules, until: Date.now() + CACHE_MS });
  return rules;
}

function forget(roomId) { cache.delete(roomId); }

function containsBlocked(words, text) {
  if (!words.length || !text) return null;
  const clean = normalize(text);
  return words.find(word => {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, 'u').test(clean);
  }) || null;
}

// Devolve uma mensagem de erro para a pessoa ou null se o envio pode seguir.
async function check({ roomId, userId, exempt, text, now = Date.now(), record = true }) {
  if (exempt) return null;
  const rules = await load(roomId);
  if (text && containsBlocked(rules.words, text)) return 'Sua mensagem tem uma palavra bloqueada nesta comunidade.';
  if (rules.slowModeSeconds > 0) {
    const key = `${roomId}:${userId}`;
    const wait = (lastSent.get(key) || 0) + rules.slowModeSeconds * 1000 - now;
    if (wait > 0) return `Modo lento ativo: aguarde ${Math.ceil(wait / 1000)} s para enviar outra mensagem.`;
    if (record) lastSent.set(key, now);
  }
  return null;
}

// Limpa registros antigos do modo lento para a memória não crescer sem limite.
setInterval(() => {
  const limit = Date.now() - 10 * 60000;
  for (const [key, at] of lastSent) if (at < limit) lastSent.delete(key);
}, 5 * 60000).unref();

module.exports = { SLOW_MODE_OPTIONS, parseWords, normalize, containsBlocked, check, load, forget };
