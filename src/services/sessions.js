// Sessões de login por dispositivo. Tokens novos carregam o id da sessão (sid);
// tokens antigos, sem sid, continuam válidos até a pessoa usar "Sair de todos os dispositivos".
const jwt = require('jsonwebtoken');
const prisma = require('../database/prisma');

const CACHE_MS = 60000;
const TOUCH_MS = 5 * 60000;
const cache = new Map();
// Conta existente e corte de tokens antigos, por usuário. Limpo ao sair de todos os dispositivos ou excluir a conta.
const USER_CACHE_MS = 30000;
const userCache = new Map();

class SessionError extends Error {}

function describeDevice(userAgent = '') {
  const ua = String(userAgent);
  const app = /PurpDesktop|Electron/i.test(ua) ? 'App Windows' : /; wv\)|Capacitor/i.test(ua) ? 'App Android' : null;
  const system = /Windows/i.test(ua) ? 'Windows' : /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iPhone/iPad'
    : /Mac OS X/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : 'Dispositivo';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Navegador';
  return `${app || browser} · ${system}`.slice(0, 160);
}

async function issueToken(userId, userAgent, db = prisma) {
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET não está configurado.');
  const session = await db.userSession.create({ data: { userId, label: describeDevice(userAgent) }, select: { id: true } });
  const token = jwt.sign({ sub: userId, sid: session.id }, process.env.JWT_SECRET, { expiresIn: '7d' });
  return { token, sessionId: session.id };
}

async function loadSession(sid) {
  const cached = cache.get(sid);
  if (cached && cached.until > Date.now()) return cached.session;
  const session = await prisma.userSession.findUnique({ where: { id: sid },
    select: { id: true, userId: true, revokedAt: true, lastSeenAt: true } });
  cache.set(sid, { session, until: Date.now() + CACHE_MS });
  return session;
}

async function loadUser(userId) {
  const cached = userCache.get(userId);
  if (cached && cached.until > Date.now()) return cached.user;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, sessionsValidAfter: true } });
  if (userCache.size > 20000) userCache.clear();
  userCache.set(userId, { user, until: Date.now() + USER_CACHE_MS });
  return user;
}
function forgetUser(userId) { userCache.delete(userId); }

function touch(session) {
  if (Date.now() - new Date(session.lastSeenAt).getTime() < TOUCH_MS) return;
  session.lastSeenAt = new Date();
  void prisma.userSession.update({ where: { id: session.id }, data: { lastSeenAt: session.lastSeenAt } })
    .catch(() => {});
}

// Valida o token e devolve { userId, sid } ou null se a conta/sessão não vale mais.
// Lança jwt.JsonWebTokenError para tokens malformados ou expirados.
async function verifyToken(token) {
  const decoded = jwt.verify(token, process.env.JWT_SECRET);
  if (decoded.purpose || typeof decoded.sub !== 'string' || !decoded.sub) throw new jwt.JsonWebTokenError('Token inválido.');
  const user = await loadUser(decoded.sub);
  if (!user) return null;
  if (typeof decoded.sid === 'string') {
    const session = await loadSession(decoded.sid);
    if (!session || session.userId !== user.id || session.revokedAt) return null;
    touch(session);
    return { userId: user.id, sid: session.id };
  }
  if (user.sessionsValidAfter && (decoded.iat || 0) * 1000 < user.sessionsValidAfter.getTime()) return null;
  return { userId: user.id, sid: null };
}

async function list(userId) {
  return prisma.userSession.findMany({ where: { userId, revokedAt: null }, orderBy: { lastSeenAt: 'desc' }, take: 50,
    select: { id: true, label: true, createdAt: true, lastSeenAt: true } });
}

function disconnect(io, userId, keepSid) {
  for (const socket of io?.sockets.sockets.values() || []) {
    if (socket.user?.id !== userId || (keepSid && socket.data.sid === keepSid)) continue;
    socket.emit('session-revoked', { message: 'Esta sessão foi encerrada em outro dispositivo.' });
    socket.disconnect(true);
  }
}

async function revoke(userId, sessionId, io) {
  const result = await prisma.userSession.updateMany({ where: { id: sessionId, userId, revokedAt: null }, data: { revokedAt: new Date() } });
  cache.delete(sessionId);
  for (const socket of io?.sockets.sockets.values() || []) if (socket.data.sid === sessionId) {
    socket.emit('session-revoked', { message: 'Esta sessão foi encerrada em outro dispositivo.' });
    socket.disconnect(true);
  }
  return result.count > 0;
}

// Encerra todas as outras sessões, inclusive tokens antigos sem sid. A atual continua.
async function revokeOthers(userId, currentSid, io) {
  const now = new Date();
  await prisma.$transaction([
    prisma.userSession.updateMany({ where: { userId, revokedAt: null, ...(currentSid ? { id: { not: currentSid } } : {}) }, data: { revokedAt: now } }),
    prisma.user.update({ where: { id: userId }, data: { sessionsValidAfter: now } }),
  ]);
  for (const [sid, entry] of cache) if (entry.session?.userId === userId && sid !== currentSid) cache.delete(sid);
  forgetUser(userId);
  disconnect(io, userId, currentSid);
}

module.exports = { SessionError, describeDevice, issueToken, verifyToken, list, revoke, revokeOthers, forgetUser };
