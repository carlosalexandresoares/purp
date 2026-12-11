// Tarefas periódicas: apaga mensagens temporárias vencidas e stories com mais de 24 horas.
const prisma = require('../database/prisma');
const media = require('./chatMedia');

async function expireDirectMessages(io, now = new Date()) {
  const rows = await prisma.directMessage.findMany({ where: { expiresAt: { lte: now }, deletedAt: null }, take: 500,
    select: { id: true, conversationId: true, conversation: { select: { userAId: true, userBId: true } } } });
  if (!rows.length) return 0;
  await prisma.directMessage.updateMany({ where: { id: { in: rows.map(row => row.id) } }, data: { deletedAt: now, content: '', mediaId: null } });
  for (const row of rows) io?.to(`user:${row.conversation.userAId}`).to(`user:${row.conversation.userBId}`)
    .emit('direct-deleted', { id: row.id, conversationId: row.conversationId, expired: true });
  return rows.length;
}

async function expireStories(now = new Date()) {
  const rows = await prisma.story.findMany({ where: { expiresAt: { lte: now } }, take: 200,
    select: { id: true, media: { select: { id: true, key: true } } } });
  if (!rows.length) return 0;
  await prisma.story.deleteMany({ where: { id: { in: rows.map(row => row.id) } } });
  for (const row of rows) if (row.media) {
    try {
      await media.remove(row.media.key);
      await prisma.chatAsset.deleteMany({ where: { id: row.media.id, stories: { none: {} } } });
    } catch (error) { console.error('Falha ao remover imagem de story vencido:', error.message); }
  }
  return rows.length;
}

function start(io, intervalMs = 60000) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try { await expireDirectMessages(io); await expireStories(); }
    catch (error) { if (error?.code !== 'P2022' && error?.code !== 'P2021') console.error('Erro na limpeza periódica:', error); }
    finally { running = false; }
  };
  const timer = setInterval(tick, intervalMs); timer.unref();
  void tick();
  return timer;
}

module.exports = { start, expireDirectMessages, expireStories };
