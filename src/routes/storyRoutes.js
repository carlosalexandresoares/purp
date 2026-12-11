// Stories de 24 horas: texto com fundo colorido ou imagem com legenda.
const express = require('express');
const multer = require('multer');
const prisma = require('../database/prisma');
const auth = require('../middleware/authMiddleware');
const media = require('../services/chatMedia');
const direct = require('../services/direct');
const notifications = require('../services/notifications');
const gamification = require('../services/gamification');

const router = express.Router();
router.use(auth);

const DAY_MS = 24 * 60 * 60 * 1000;
const BACKGROUNDS = ['aurora', 'sunset', 'ocean', 'forest', 'night', 'candy'];
const DAILY_LIMIT = 30;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: media.MAX_IMAGE_BYTES, files: 1, fields: 4 } }).single('file');
const problem = (message, status = 400) => Object.assign(new Error(message), { status });
const fail = (res, error) => {
  if (!error.status) console.error('Erro nos stories:', error);
  res.status(error.status || 500).json({ message: error.status ? error.message : 'Não foi possível concluir a ação.' });
};
const storySelect = { id: true, userId: true, type: true, content: true, background: true, mediaId: true, createdAt: true, expiresAt: true };

// Pode ver: a própria pessoa; perfis públicos; perfis privados só para quem segue. Bloqueios escondem tudo.
async function canSee(viewerId, authorId) {
  if (viewerId === authorId) return true;
  if (await direct.blocked(viewerId, authorId)) return false;
  const author = await prisma.user.findUnique({ where: { id: authorId }, select: { profileVisibility: true } });
  if (!author) return false;
  if (author.profileVisibility === 'PUBLIC') return true;
  return Boolean(await prisma.follow.findUnique({ where: { followerId_followedId: { followerId: viewerId, followedId: authorId } }, select: { followerId: true } }));
}

async function withSeen(viewerId, stories) {
  if (!stories.length) return [];
  const seen = new Set((await prisma.storyView.findMany({ where: { userId: viewerId, storyId: { in: stories.map(item => item.id) } },
    select: { storyId: true } })).map(item => item.storyId));
  return stories.map(story => ({ ...story, seen: story.userId === viewerId || seen.has(story.id) }));
}

async function createStory(userId, data, io) {
  const recent = await prisma.story.count({ where: { userId, createdAt: { gte: new Date(Date.now() - DAY_MS) } } });
  if (recent >= DAILY_LIMIT) throw problem(`Você pode publicar até ${DAILY_LIMIT} stories por dia.`, 429);
  const story = await prisma.story.create({ data: { userId, expiresAt: new Date(Date.now() + DAY_MS), ...data }, select: storySelect });
  void gamification.syncAchievements(userId, io).catch(error => console.error('Falha ao conferir conquistas:', error));
  return story;
}

// Quem eu sigo e eu mesmo, cada um com seus stories ativos. Quem tem story não visto aparece primeiro.
router.get('/feed', async (req, res) => {
  try {
    const now = new Date();
    const [following, blocks] = await Promise.all([
      prisma.follow.findMany({ where: { followerId: req.userId }, take: 500, select: { followedId: true } }),
      prisma.userBlock.findMany({ where: { OR: [{ blockerId: req.userId }, { blockedId: req.userId }] }, select: { blockerId: true, blockedId: true } }),
    ]);
    const hidden = new Set(blocks.flatMap(item => [item.blockerId, item.blockedId]));
    const ids = [req.userId, ...following.map(item => item.followedId).filter(id => !hidden.has(id))];
    const stories = await prisma.story.findMany({ where: { userId: { in: ids }, expiresAt: { gt: now } },
      orderBy: { createdAt: 'asc' }, take: 600, select: { ...storySelect, user: { select: { id: true, username: true, avatar: true } } } });
    const marked = await withSeen(req.userId, stories);
    const groups = new Map();
    for (const { user, ...story } of marked) {
      if (!groups.has(user.id)) groups.set(user.id, { user, stories: [] });
      groups.get(user.id).stories.push(story);
    }
    const list = [...groups.values()].map(group => ({ ...group, allSeen: group.stories.every(story => story.seen) }));
    list.sort((a, b) => (b.user.id === req.userId) - (a.user.id === req.userId) || a.allSeen - b.allSeen ||
      new Date(b.stories.at(-1).createdAt) - new Date(a.stories.at(-1).createdAt));
    res.json({ groups: list, mine: groups.has(req.userId) });
  } catch (error) { fail(res, error); }
});

router.get('/users/:id', async (req, res) => {
  try {
    if (!await canSee(req.userId, req.params.id)) return res.json({ stories: [] });
    const stories = await prisma.story.findMany({ where: { userId: req.params.id, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'asc' }, take: 60, select: storySelect });
    res.json({ stories: await withSeen(req.userId, stories) });
  } catch (error) { fail(res, error); }
});

router.post('/', async (req, res) => {
  try {
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    const background = BACKGROUNDS.includes(req.body?.background) ? req.body.background : 'aurora';
    if (!content || content.length > 300) throw problem('Escreva de 1 a 300 caracteres.');
    res.status(201).json({ story: await createStory(req.userId, { type: 'TEXT', content, background }, req.app.get('io')) });
  } catch (error) { fail(res, error); }
});

router.post('/image', (req, res, next) => upload(req, res, error => error
  ? res.status(400).json({ message: 'Envie uma imagem de até 5 MB.' }) : next()), async (req, res) => {
  let stored;
  try {
    const content = typeof req.body?.content === 'string' ? req.body.content.trim().slice(0, 300) : '';
    const prepared = await media.prepareImage(req.file?.buffer, 'STORY_IMAGE');
    stored = await media.put('STORY_IMAGE', req.userId, null, prepared);
    const asset = await prisma.chatAsset.create({ data: stored, select: { id: true } });
    stored = null;
    res.status(201).json({ story: await createStory(req.userId, { type: 'IMAGE', content, mediaId: asset.id }, req.app.get('io')) });
  } catch (error) {
    if (stored) await media.remove(stored.key).catch(console.error);
    fail(res, error);
  }
});

async function loadVisible(req) {
  const story = await prisma.story.findUnique({ where: { id: req.params.id }, select: { ...storySelect, media: { select: { key: true, mimeType: true } } } });
  if (!story || story.expiresAt <= new Date() || !await canSee(req.userId, story.userId)) throw problem('Story indisponível.', 404);
  return story;
}

router.get('/:id/media', async (req, res) => {
  try {
    const story = await loadVisible(req);
    if (!story.media) throw problem('Imagem indisponível.', 404);
    const data = await media.get(story.media.key);
    res.set({ 'Content-Type': story.media.mimeType, 'Content-Length': String(data.length),
      'Cache-Control': 'private, max-age=600', 'X-Content-Type-Options': 'nosniff' });
    res.end(data);
  } catch (error) { fail(res, error); }
});

router.post('/:id/view', async (req, res) => {
  try {
    const story = await loadVisible(req);
    if (story.userId !== req.userId) await prisma.storyView.upsert({ where: { storyId_userId: { storyId: story.id, userId: req.userId } },
      create: { storyId: story.id, userId: req.userId }, update: {} });
    res.json({ seen: true });
  } catch (error) { fail(res, error); }
});

router.get('/:id/viewers', async (req, res) => {
  try {
    const story = await prisma.story.findUnique({ where: { id: req.params.id }, select: { userId: true } });
    if (!story || story.userId !== req.userId) throw problem('Só quem publicou vê quem assistiu.', 403);
    const views = await prisma.storyView.findMany({ where: { storyId: req.params.id }, orderBy: { viewedAt: 'desc' }, take: 200,
      select: { viewedAt: true, user: { select: { id: true, username: true, avatar: true } } } });
    res.json({ viewers: views.map(item => ({ ...item.user, viewedAt: item.viewedAt })) });
  } catch (error) { fail(res, error); }
});

router.delete('/:id', async (req, res) => {
  try {
    const story = await prisma.story.findUnique({ where: { id: req.params.id }, select: { userId: true, media: { select: { id: true, key: true } } } });
    if (!story || story.userId !== req.userId) throw problem('Story indisponível.', 404);
    await prisma.story.delete({ where: { id: req.params.id } });
    if (story.media) {
      await media.remove(story.media.key).catch(error => console.error('Falha ao remover imagem do story:', error.message));
      await prisma.chatAsset.deleteMany({ where: { id: story.media.id, stories: { none: {} } } });
    }
    res.json({ deleted: true });
  } catch (error) { fail(res, error); }
});

// Responder um story: vai como mensagem privada se já existir conversa ativa; senão, como notificação.
router.post('/:id/reply', async (req, res) => {
  try {
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    if (!content || content.length > 500) throw problem('Escreva de 1 a 500 caracteres.');
    const story = await loadVisible(req);
    if (story.userId === req.userId) throw problem('Você não pode responder seu próprio story.');
    const io = req.app.get('io');
    const sender = await prisma.user.findUnique({ where: { id: req.userId }, select: { id: true, username: true } });
    const [userAId, userBId] = direct.pair(req.userId, story.userId);
    const conversation = await prisma.directConversation.findUnique({ where: { userAId_userBId: { userAId, userBId } },
      select: { id: true, userAId: true, userBId: true, status: true, disappearingSeconds: true } });
    const quote = story.type === 'TEXT' ? `“${story.content.slice(0, 80)}”` : 'sua foto';
    if (conversation?.status === 'ACTIVE' && !await direct.blocked(userAId, userBId)) {
      const message = await prisma.$transaction(async tx => {
        const created = await tx.directMessage.create({ data: { conversationId: conversation.id, senderId: req.userId, type: 'TEXT',
          content: `↩ Respondeu ao story ${quote}: ${content}`.slice(0, 2000),
          expiresAt: conversation.disappearingSeconds ? new Date(Date.now() + conversation.disappearingSeconds * 1000) : null },
        select: direct.messageSelect });
        await tx.directConversation.update({ where: { id: conversation.id }, data: { updatedAt: new Date() } });
        return created;
      });
      io.to(`user:${userAId}`).to(`user:${userBId}`).emit('direct-message', direct.publicMessage(message));
      void notifications.publish({ recipientId: story.userId, actorId: req.userId, kind: 'DIRECT_MESSAGE', sourceKey: `direct:${message.id}`,
        title: 'Resposta ao seu story', body: `${sender.username}: ${content}`, href: `/direct.html?conversation=${conversation.id}&message=${message.id}`, io })
        .catch(error => console.error('Falha na notificação de story:', error));
      return res.json({ sent: 'direct', conversationId: conversation.id });
    }
    await notifications.publish({ recipientId: story.userId, actorId: req.userId, kind: 'STORY_REPLY',
      sourceKey: `story-reply:${story.id}:${req.userId}:${Date.now()}`, title: `${sender.username} respondeu ao seu story`,
      body: content, href: `/perfil.html?id=${encodeURIComponent(req.userId)}`, io });
    res.json({ sent: 'notification' });
  } catch (error) { fail(res, error); }
});

module.exports = router;
