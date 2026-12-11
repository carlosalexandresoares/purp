// Encaminhar mensagens de texto entre salas e conversas privadas.
const prisma = require('../database/prisma');
const chatMessages = require('./chatMessages');
const direct = require('./direct');
const moderation = require('./moderation');
const roomRules = require('./roomRules');
const notifications = require('./notifications');

const problem = (message, status = 400) => Object.assign(new Error(message), { status });
const MAX_TARGETS = 5;

async function sourceText(userId, source) {
  if (!source || typeof source.id !== 'string' || source.id.length > 60) throw problem('Mensagem inválida.');
  if (source.kind === 'room') {
    const message = await prisma.message.findUnique({ where: { id: source.id }, select: { roomId: true, type: true, content: true, deletedAt: true } });
    if (!message || message.deletedAt || !await chatMessages.roomAccess(userId, message.roomId)) throw problem('Mensagem indisponível.', 404);
    if (message.type !== 'TEXT') throw problem('Por enquanto só mensagens de texto podem ser encaminhadas.');
    return message.content;
  }
  if (source.kind === 'direct') {
    const message = await prisma.directMessage.findUnique({ where: { id: source.id },
      select: { conversationId: true, type: true, content: true, deletedAt: true, viewOnce: true } });
    if (!message || message.deletedAt || !await direct.access(userId, message.conversationId)) throw problem('Mensagem indisponível.', 404);
    if (message.type !== 'TEXT' || message.viewOnce) throw problem('Por enquanto só mensagens de texto podem ser encaminhadas.');
    return message.content;
  }
  throw problem('Origem inválida.');
}

async function toRoom(io, user, roomId, text) {
  const membership = await prisma.roomMember.findUnique({ where: { userId_roomId: { userId: user.id, roomId } }, select: { role: true } });
  if (!membership) throw problem('Você não participa desta sala.', 403);
  if (await moderation.activeSanction(roomId, user.id)) throw problem('Você está temporariamente silenciado nesta comunidade.', 403);
  const ruleError = await roomRules.check({ roomId, userId: user.id, text,
    exempt: user.isSiteAdmin || ['OWNER', 'CO_ADMIN'].includes(membership.role) });
  if (ruleError) throw problem(ruleError, 429);
  const saved = await prisma.message.create({ data: { roomId, userId: user.id, content: text.slice(0, 1000), forwarded: true },
    select: chatMessages.messageSelect });
  io.to(roomId).emit('chat-message', chatMessages.format(saved));
  return saved.id;
}

async function toDirect(io, user, conversationId, text) {
  const conversation = await direct.access(user.id, conversationId);
  if (!conversation || conversation.status !== 'ACTIVE') throw problem('Conversa indisponível.', 404);
  if (await direct.blocked(conversation.userAId, conversation.userBId)) throw problem('Conversa bloqueada.', 403);
  const otherId = direct.otherId(conversation, user.id);
  const recipient = await prisma.user.findUnique({ where: { id: otherId }, select: { id: true, directPrivacy: true } });
  if (!recipient || !await direct.canRequest(user.id, recipient)) throw problem('Esta pessoa não recebe mensagens suas.', 403);
  const settings = await prisma.directConversation.findUnique({ where: { id: conversationId }, select: { disappearingSeconds: true } });
  const online = io.sockets.adapter.rooms.get(`user:${otherId}`)?.size > 0;
  const message = await prisma.$transaction(async tx => {
    const created = await tx.directMessage.create({ data: { conversationId, senderId: user.id, type: 'TEXT',
      content: text.slice(0, 2000), forwarded: true, deliveredAt: online ? new Date() : null,
      expiresAt: settings.disappearingSeconds ? new Date(Date.now() + settings.disappearingSeconds * 1000) : null },
    select: direct.messageSelect });
    await tx.directConversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } });
    return created;
  });
  io.to(`user:${conversation.userAId}`).to(`user:${conversation.userBId}`).emit('direct-message', direct.publicMessage(message));
  const muted = await prisma.directSettings.findUnique({ where: { conversationId_userId: { conversationId, userId: otherId } }, select: { muted: true } });
  if (!muted?.muted) void notifications.publish({ recipientId: otherId, actorId: user.id, kind: 'DIRECT_MESSAGE',
    sourceKey: `direct:${message.id}`, title: 'Nova mensagem privada', body: `${user.username} encaminhou uma mensagem.`,
    href: `/direct.html?conversation=${conversationId}&message=${message.id}`, io }).catch(error => console.error('Falha na notificação de DM:', error));
  return message.id;
}

async function forward(io, userId, source, targets) {
  if (!Array.isArray(targets) || !targets.length || targets.length > MAX_TARGETS) throw problem(`Escolha de 1 a ${MAX_TARGETS} destinos.`);
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, username: true, isSiteAdmin: true } });
  const text = await sourceText(userId, source);
  const results = [];
  for (const target of targets) {
    try {
      if (typeof target?.id !== 'string' || target.id.length > 60) throw problem('Destino inválido.');
      const id = target.kind === 'room' ? await toRoom(io, user, target.id, text)
        : target.kind === 'direct' ? await toDirect(io, user, target.id, text) : (() => { throw problem('Destino inválido.'); })();
      results.push({ ...target, success: true, messageId: id });
    } catch (error) {
      if (!error.status) console.error('Erro ao encaminhar:', error);
      results.push({ ...target, success: false, message: error.status ? error.message : 'Não foi possível encaminhar.' });
    }
  }
  return results;
}

async function targets(userId) {
  const [rooms, conversations] = await Promise.all([
    prisma.roomMember.findMany({ where: { userId, room: { OR: [{ ownerId: { not: null } }, { id: 'geral' }] } },
      orderBy: { room: { updatedAt: 'desc' } }, take: 40, select: { room: { select: { id: true, name: true, isPrivate: true } } } }),
    prisma.directConversation.findMany({ where: { status: 'ACTIVE', OR: [{ userAId: userId }, { userBId: userId }] },
      orderBy: { updatedAt: 'desc' }, take: 40,
      select: { id: true, userAId: true, userA: { select: { id: true, username: true, avatar: true } }, userB: { select: { id: true, username: true, avatar: true } } } }),
  ]);
  return {
    rooms: rooms.map(item => item.room),
    conversations: conversations.map(item => ({ id: item.id, other: item.userAId === userId ? item.userB : item.userA })),
  };
}

module.exports = { forward, targets, sourceText, MAX_TARGETS };
