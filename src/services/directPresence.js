const prisma = require('../database/prisma');
const direct = require('./direct');

// Presença, entrega e leitura das conversas privadas.
// Os recibos usam marcas de tempo: "deliveredAt"/"readAt" valem para todas as
// mensagens do remetente criadas até aquele instante na conversa.

const userRoom = id => `user:${id}`;
const connected = (io, userId) => (io.sockets.adapter.rooms.get(userRoom(userId))?.size || 0) > 0;
const iso = value => value instanceof Date ? value.toISOString() : value || null;

// O que outra pessoa pode ver da presença. Contas invisíveis não revelam nada.
function view(io, user) {
  if (!user || user.presenceStatus === 'INVISIBLE') return { online: false, lastSeenAt: null };
  return { online: connected(io, user.id), lastSeenAt: iso(user.lastSeenAt) };
}

function publicOther(io, user) {
  if (!user) return user;
  const { lastSeenAt, ...rest } = user;
  const hidden = user.presenceStatus === 'INVISIBLE';
  return { ...rest, ...(hidden ? { presenceStatus: null, statusText: null } : {}), ...view(io, user) };
}

// Pessoas com conversa ativa e sem bloqueio: são elas que recebem a presença.
async function contacts(userId, db = prisma) {
  const rows = await db.directConversation.findMany({ where: { status: 'ACTIVE',
    OR: [{ userAId: userId }, { userBId: userId }] }, select: { userAId: true, userBId: true } });
  const ids = [...new Set(rows.map(row => direct.otherId(row, userId)))];
  if (!ids.length) return [];
  const blocks = await db.userBlock.findMany({ where: { OR: [
    { blockerId: userId, blockedId: { in: ids } }, { blockedId: userId, blockerId: { in: ids } },
  ] }, select: { blockerId: true, blockedId: true } });
  const blocked = new Set(blocks.flatMap(item => [item.blockerId, item.blockedId]));
  return ids.filter(id => !blocked.has(id));
}

async function broadcast(io, userId, db = prisma) {
  const user = await db.user.findUnique({ where: { id: userId },
    select: { id: true, presenceStatus: true, lastSeenAt: true } });
  if (!user) return;
  const ids = await contacts(userId, db);
  if (ids.length) io.to(ids.map(userRoom)).emit('direct-presence', { userId, ...view(io, user) });
}

// Marca como entregues as mensagens pendentes recebidas pela conta e avisa cada remetente.
// As datas das mensagens podem vir de outro relógio (banco): a marca nunca fica antes da mensagem mais nova.
const notBefore = (now, latest) => latest instanceof Date && latest > now ? latest : now;

async function markDelivered(io, userId, db = prisma, now = new Date()) {
  const base = { senderId: { not: userId }, deliveredAt: null,
    conversation: { OR: [{ userAId: userId }, { userBId: userId }] } };
  const pending = await db.directMessage.findMany({ where: base, distinct: ['conversationId'],
    select: { conversationId: true, senderId: true } });
  if (!pending.length) return 0;
  const newest = await db.directMessage.aggregate({ where: base, _max: { createdAt: true } });
  const at = notBefore(now, newest?._max?.createdAt);
  const result = await db.directMessage.updateMany({ where: { ...base, createdAt: { lte: at } }, data: { deliveredAt: at } });
  for (const item of pending) io.to(userRoom(item.senderId)).emit('direct-delivered', {
    conversationId: item.conversationId, deliveredAt: at.toISOString(),
  });
  return result.count;
}

// Marca como lidas as mensagens recebidas em uma conversa e avisa os dois participantes
// (o leitor também, para sincronizar os contadores em outros aparelhos).
async function markRead(io, conversation, readerId, db = prisma, now = new Date()) {
  const latest = await db.directMessage.findFirst({ where: { conversationId: conversation.id, senderId: { not: readerId } },
    orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
  const at = notBefore(now, latest?.createdAt);
  const result = await db.directMessage.updateMany({ where: { conversationId: conversation.id,
    senderId: { not: readerId }, readAt: null, createdAt: { lte: at } }, data: { readAt: at } });
  await db.directMessage.updateMany({ where: { conversationId: conversation.id,
    senderId: { not: readerId }, deliveredAt: null, createdAt: { lte: at } }, data: { deliveredAt: at } });
  if (result.count) io.to(userRoom(conversation.userAId)).to(userRoom(conversation.userBId)).emit('direct-read', {
    conversationId: conversation.id, readerId, readAt: at.toISOString(),
  });
  return result.count;
}

function attach(io, socket, db = prisma) {
  const userId = socket.user.id;
  const log = label => error => console.error(`Erro de presença (${label}):`, error);
  if ((io.sockets.adapter.rooms.get(userRoom(userId))?.size || 0) === 1) broadcast(io, userId, db).catch(log('conexão'));
  markDelivered(io, userId, db).catch(log('entrega'));
  socket.on('disconnect', () => {
    if (connected(io, userId)) return;
    db.user.update({ where: { id: userId }, data: { lastSeenAt: new Date() } })
      .then(() => connected(io, userId) ? null : broadcast(io, userId, db))
      .catch(log('desconexão'));
  });
}

module.exports = { connected, view, publicOther, contacts, broadcast, markDelivered, markRead, attach };
