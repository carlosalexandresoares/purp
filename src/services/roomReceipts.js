const prisma = require('../database/prisma');

// Leitura nas salas: cada participante guarda até quando leu (RoomMember.lastReadAt).
// O autor de uma mensagem calcula quantos já leram comparando essas marcas com a data da mensagem.

const READ_THROTTLE_MS = 1000;
const LOOKBACK_MS = 7 * 86400000;
const MAX_READS = 5000;

async function readState(roomId, userId, db = prisma) {
  const [memberCount, reads] = await Promise.all([
    db.roomMember.count({ where: { roomId, userId: { not: userId } } }),
    db.roomMember.findMany({ where: { roomId, userId: { not: userId }, lastReadAt: { not: null } },
      orderBy: { lastReadAt: 'desc' }, take: MAX_READS, select: { userId: true, lastReadAt: true } }),
  ]);
  return { roomId, memberCount, reads: reads.map(item => ({ userId: item.userId, readAt: item.lastReadAt.toISOString() })) };
}

// Registra a leitura e avisa só os autores das mensagens que acabaram de ser lidas.
async function markRead(io, roomId, userId, db = prisma, now = new Date()) {
  const member = await db.roomMember.findUnique({ where: { userId_roomId: { userId, roomId } }, select: { lastReadAt: true } });
  if (!member) return { updated: false, authors: [] };
  if (member.lastReadAt && now - member.lastReadAt < READ_THROTTLE_MS) return { updated: false, authors: [] };
  const since = member.lastReadAt && now - member.lastReadAt < LOOKBACK_MS ? member.lastReadAt : new Date(now - LOOKBACK_MS);
  // As datas das mensagens podem vir de outro relógio (banco): a marca nunca fica antes da mensagem mais nova.
  const latest = await db.message.findFirst({ where: { roomId }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
  const readAt = latest?.createdAt > now ? latest.createdAt : now;
  const authored = await db.message.findMany({ where: { roomId, userId: { not: userId }, deletedAt: null,
    createdAt: { gt: since, lte: readAt } }, distinct: ['userId'], take: 200, select: { userId: true } });
  await db.roomMember.update({ where: { userId_roomId: { userId, roomId } }, data: { lastReadAt: readAt } });
  const authors = authored.map(item => item.userId);
  if (authors.length) io.to(authors.map(id => `user:${id}`)).emit('chat-read', { roomId, userId, readAt: readAt.toISOString() });
  return { updated: true, authors };
}

module.exports = { readState, markRead, READ_THROTTLE_MS };
