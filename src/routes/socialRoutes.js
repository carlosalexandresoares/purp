const express = require("express");
const prisma = require("../database/prisma");
const auth = require("../middleware/authMiddleware");
const reputation = require('../services/reputation');
const { notify } = require('./reputationRoutes');
const { isSiteAdmin } = require('../middleware/siteAdmin');
const notifications = require('../services/notifications');
const socialFeed = require('../services/socialFeed');
const gamification = require('../services/gamification');
const moderation = require('../services/moderation');

const router = express.Router();
router.use(auth);

async function profile(req, res) {
  try {
    const profileSelect = {
      id: true, username: true, avatar: true, banner: true,
      bio: true, xp: true, level: true, createdAt: true, profileVisibility: true,
      _count: { select: { followers: true, following: true, posts: true } },
    };
    const id = String(req.params.id);
    const loadUser = async () => {
      try {
        return await prisma.user.findUnique({ where: { id }, select: { ...profileSelect, presenceStatus: true, statusText: true, nowPlaying: true } });
      } catch (error) {
        if (error.code !== 'P2022') throw error;
        const user = await prisma.user.findUnique({ where: { id }, select: profileSelect });
        if (user) Object.assign(user, { presenceStatus: 'ONLINE', statusText: null });
        return user;
      }
    };
    // Tudo que não depende do perfil carregado vai junto, numa etapa só.
    const [user, viewerIsAdmin, follow, checkin, moderator, blocked, activeStory] = await Promise.all([
      loadUser(),
      isSiteAdmin(req.userId),
      req.userId === id ? null : prisma.follow.findUnique({ where: { followerId_followedId: { followerId: req.userId, followedId: id } } }),
      reputation.checkinStatus(id),
      prisma.roomMember.findMany({ where: { userId: req.userId, role: { in: ['OWNER', 'CO_ADMIN'] } }, select: { roomId: true } }),
      prisma.userBlock.findUnique({ where: { blockerId_blockedId: { blockerId: req.userId, blockedId: id } }, select: { blockerId: true } })
        .catch(error => { if (error.code === 'P2021') return null; throw error; }),
      prisma.story.findFirst({ where: { userId: id, expiresAt: { gt: new Date() } }, select: { id: true } })
        .catch(error => { if (['P2021', 'P2022'].includes(error.code)) return null; throw error; }),
    ]);
    if (!user) return res.status(404).json({ message: "Perfil não encontrado." });
    if (user.profileVisibility === 'PRIVATE' && req.userId !== user.id && !viewerIsAdmin)
      return res.status(403).json({ message: 'Este perfil é privado.' });
    const rank = await prisma.user.count({ where: { OR: [{ xp: { gt: user.xp } }, { xp: user.xp, id: { lt: user.id } }] } });
    res.json({
      user: {
        ...user,
        ...reputation.progress(user.xp), rank: rank + 1, checkin,
        viewerIsModerator: moderator.length > 0 || viewerIsAdmin,
        viewerModeratedRoomIds: moderator.map(item => item.roomId),
        followersCount: user._count.followers,
        followingCount: user._count.following,
        postsCount: user._count.posts,
        isFollowing: Boolean(follow),
        isSelf: req.userId === user.id,
        isBlockedByMe: Boolean(blocked),
        hasStory: Boolean(activeStory),
        presenceStatus: user.presenceStatus === 'INVISIBLE' && req.userId !== user.id ? null : user.presenceStatus,
        statusText: user.presenceStatus === 'INVISIBLE' && req.userId !== user.id ? null : user.statusText,
        _count: undefined,
      },
    });
  } catch (error) {
    console.error("Erro ao carregar perfil:", error);
    res.status(500).json({ message: "Não foi possível carregar o perfil." });
  }
}

// Sugestões de amizade: amigos de quem você segue e gente das suas comunidades.
// As sugestões mudam devagar: ficam guardadas 5 minutos por pessoa.
const SUGGESTION_CACHE_MS = 5 * 60000;
const suggestionCache = new Map();
router.get('/people/suggestions', async (req, res) => {
  try {
    const me = req.userId;
    const cached = suggestionCache.get(me);
    if (cached && cached.until > Date.now()) return res.json(cached.payload);
    const [following, rooms, blocks] = await Promise.all([
      prisma.follow.findMany({ where: { followerId: me }, take: 500, select: { followedId: true } }),
      prisma.roomMember.findMany({ where: { userId: me }, take: 100, select: { roomId: true } }),
      prisma.userBlock.findMany({ where: { OR: [{ blockerId: me }, { blockedId: me }] }, select: { blockerId: true, blockedId: true } }),
    ]);
    const exclude = new Set([me, ...following.map(item => item.followedId), ...blocks.flatMap(item => [item.blockerId, item.blockedId])]);
    const followingIds = following.map(item => item.followedId);
    const roomIds = rooms.map(item => item.roomId).filter(id => id !== 'geral');
    const [friendsOfFriends, roommates] = await Promise.all([
      followingIds.length ? prisma.follow.groupBy({ by: ['followedId'], where: { followerId: { in: followingIds }, followedId: { notIn: [...exclude] } },
        _count: { _all: true }, orderBy: { _count: { followedId: 'desc' } }, take: 60 }) : [],
      roomIds.length ? prisma.roomMember.groupBy({ by: ['userId'], where: { roomId: { in: roomIds }, userId: { notIn: [...exclude] } },
        _count: { _all: true }, orderBy: { _count: { userId: 'desc' } }, take: 60 }) : [],
    ]);
    const scores = new Map();
    const bump = (id, field, count) => { const entry = scores.get(id) || { mutual: 0, rooms: 0 }; entry[field] = count; scores.set(id, entry); };
    for (const row of friendsOfFriends) bump(row.followedId, 'mutual', row._count._all);
    for (const row of roommates) bump(row.userId, 'rooms', row._count._all);
    let ranked = [...scores].map(([id, entry]) => ({ id, ...entry, score: entry.mutual * 2 + entry.rooms }))
      .sort((a, b) => b.score - a.score).slice(0, 12);
    // Conta nova, sem conexões: sugere quem está mais ativo no Purp.
    if (!ranked.length) ranked = (await prisma.user.findMany({ where: { id: { notIn: [...exclude] }, profileVisibility: 'PUBLIC' },
      orderBy: [{ xp: 'desc' }], take: 8, select: { id: true } })).map(item => ({ id: item.id, mutual: 0, rooms: 0, popular: true }));
    const users = await prisma.user.findMany({ where: { id: { in: ranked.map(item => item.id) } },
      select: { id: true, username: true, avatar: true, level: true, bio: true } });
    const byId = new Map(users.map(user => [user.id, user]));
    const payload = { suggestions: ranked.filter(item => byId.has(item.id)).map(item => {
      const reasons = [];
      if (item.mutual) reasons.push(item.mutual === 1 ? '1 conexão em comum' : `${item.mutual} conexões em comum`);
      if (item.rooms) reasons.push(item.rooms === 1 ? '1 comunidade em comum' : `${item.rooms} comunidades em comum`);
      if (item.popular) reasons.push('Ativo no Purp');
      return { ...byId.get(item.id), reason: reasons.join(' · ') };
    }) };
    if (suggestionCache.size > 5000) suggestionCache.clear();
    suggestionCache.set(me, { payload, until: Date.now() + SUGGESTION_CACHE_MS });
    res.json(payload);
  } catch (error) {
    console.error('Erro nas sugestões de amizade:', error);
    res.status(500).json({ message: 'Não foi possível carregar sugestões.' });
  }
});

router.get("/users/:id", profile);

async function listConnections(req, res, kind) {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.params.id },
      select: { id: true },
    });
    if (!user) return res.status(404).json({ message: "Perfil não encontrado." });
    const visibility = await prisma.user.findUnique({ where: { id: user.id }, select: { profileVisibility: true } });
    if (visibility?.profileVisibility === 'PRIVATE' && req.userId !== user.id && !await isSiteAdmin(req.userId))
      return res.status(403).json({ message: 'Este perfil é privado.' });

    const offset = Math.max(0, Math.min(10000, Number.parseInt(req.query.offset, 10) || 0));
    const isFollowers = kind === "followers";
    const follows = await prisma.follow.findMany({
      where: isFollowers ? { followedId: user.id } : { followerId: user.id },
      orderBy: { createdAt: "desc" },
      skip: offset,
      take: 51,
      select: {
        follower: isFollowers ? { select: { id: true, username: true, avatar: true, bio: true } } : false,
        followed: isFollowers ? false : { select: { id: true, username: true, avatar: true, bio: true } },
      },
    });
    res.json({
      users: follows.slice(0, 50).map((follow) => isFollowers ? follow.follower : follow.followed),
      hasMore: follows.length > 50,
      nextOffset: offset + Math.min(follows.length, 50),
    });
  } catch (error) {
    console.error("Erro ao listar conexões do perfil:", error);
    res.status(500).json({ message: "Não foi possível carregar esta lista." });
  }
}

router.get("/users/:id/followers", (req, res) => listConnections(req, res, "followers"));
router.get("/users/:id/following", (req, res) => listConnections(req, res, "following"));

router.post("/users/:id/follow", async (req, res) => {
  if (req.params.id === req.userId) return res.status(400).json({ message: "Você não pode seguir a si mesmo." });
  try {
    const user = await prisma.user.findUnique({ where: { id: req.params.id }, select: { id: true } });
    if (!user) return res.status(404).json({ message: "Perfil não encontrado." });
    if (await prisma.userBlock.findFirst({ where: { OR: [
      { blockerId: req.userId, blockedId: user.id }, { blockerId: user.id, blockedId: req.userId },
    ] }, select: { blockerId: true } })) return res.status(403).json({ message: 'Interação indisponível.' });
    const previous = await prisma.follow.findUnique({ where: { followerId_followedId: { followerId: req.userId, followedId: user.id } }, select: { followerId: true } });
    const follow = await prisma.follow.upsert({
      where: { followerId_followedId: { followerId: req.userId, followedId: user.id } },
      update: {},
      create: { followerId: req.userId, followedId: user.id },
    });
    if (!previous) {
      void notifications.publish({ recipientId: user.id, actorId: req.userId, kind: 'FOLLOW',
        sourceKey: `follow:${req.userId}:${user.id}:${follow.createdAt.toISOString()}`, title: 'Novo seguidor',
        body: 'Alguém começou a seguir você.', href: `/perfil.html?id=${encodeURIComponent(req.userId)}`,
        io: req.app.get('io') }).catch(error => console.error('Falha na notificação de seguidor:', error));
    }
    res.json({ isFollowing: true });
  } catch (error) {
    console.error("Erro ao seguir usuário:", error);
    res.status(500).json({ message: "Não foi possível seguir este usuário." });
  }
});

router.delete("/users/:id/follow", async (req, res) => {
  try {
    await prisma.follow.deleteMany({ where: { followerId: req.userId, followedId: req.params.id } });
    res.json({ isFollowing: false });
  } catch (error) {
    console.error("Erro ao deixar de seguir:", error);
    res.status(500).json({ message: "Não foi possível deixar de seguir." });
  }
});

router.get("/users/:id/posts", async (req, res) => {
  try {
    const owner = await prisma.user.findUnique({ where: { id: req.params.id },
      select: { profileVisibility: true } });
    if (!owner) return res.status(404).json({ message: 'Perfil não encontrado.' });
    if (owner.profileVisibility === 'PRIVATE' && req.userId !== req.params.id && !await isSiteAdmin(req.userId))
      return res.status(403).json({ message: 'Este perfil é privado.' });
    const posts = await prisma.post.findMany({
      where: { AND: [{ userId: req.params.id }, socialFeed.visibleWhere(req.userId)] }, orderBy: { createdAt: "desc" }, take: 50,
      select: { id: true, roomId: true, content: true, createdAt: true, featuredAt: true, sharedPost: { select: { id: true, content: true, user: { select: { username: true } } } }, likes: { where: { userId: req.userId }, select: { userId: true } }, _count: { select: { likes: true, comments: true } } },
    });
    res.json({ posts });
  } catch (error) {
    console.error("Erro ao listar posts:", error);
    res.status(500).json({ message: "Não foi possível carregar os posts." });
  }
});

router.post("/posts", async (req, res) => {
  const content = typeof req.body.content === "string" ? req.body.content.trim() : "";
  const roomId = typeof req.body.roomId === 'string' ? req.body.roomId : null;
  if (!content || content.length > 1000) return res.status(400).json({ message: "O post deve ter entre 1 e 1000 caracteres." });
  if (roomId && roomId.length > 100) return res.status(400).json({ message: 'Comunidade inválida.' });
  try {
    if (roomId && !await prisma.roomMember.findUnique({ where: { userId_roomId: { userId: req.userId, roomId } } }))
      return res.status(403).json({ message: 'Entre na comunidade para publicar nela.' });
    if (roomId && await moderation.activeSanction(roomId, req.userId, ['SUSPEND']))
      return res.status(403).json({ message: 'Sua participação está suspensa temporariamente.' });
    const { post, xpResult } = await prisma.$transaction(async tx => {
      const post = await tx.post.create({ data: { content, userId: req.userId, roomId }, select: { id: true, content: true, createdAt: true } });
      const user = await reputation.locked(tx, req.userId);
      const xpResult = await reputation.award(tx, user, 10, 'POST_CREATED', `post:${post.id}`);
      return { post, xpResult };
    });
    notify(req, req.userId, xpResult, 'POST_CREATED');
    void gamification.syncAchievements(req.userId, req.app.get('io')).catch(error => console.error('Falha ao conferir conquistas:', error));
    res.status(201).json({ post });
  } catch (error) {
    console.error("Erro ao publicar post:", error);
    res.status(500).json({ message: "Não foi possível publicar." });
  }
});

router.post('/posts/:id/like', async (req, res) => {
  try {
    const post = await socialFeed.visiblePost(req.userId, req.params.id);
    if (!post) return res.status(404).json({ message: 'Publicação não encontrada.' });
    if (post.userId === req.userId) return res.status(400).json({ message: 'Você não pode curtir sua publicação.' });
    const result = await prisma.$transaction(async tx => {
      const user = await reputation.locked(tx, post.userId);
      const inserted = await tx.$queryRaw`INSERT INTO "PostLike" ("postId", "userId") VALUES (${post.id}, ${req.userId}) ON CONFLICT DO NOTHING RETURNING "postId"`;
      if (!inserted.length) return null;
      return reputation.award(tx, user, 1, 'POST_LIKED', `like:${post.id}:${req.userId}`);
    });
    if (result) {
      notify(req, post.userId, result, 'POST_LIKED');
      void gamification.syncAchievements(post.userId, req.app.get('io')).catch(error => console.error('Falha ao conferir conquistas:', error));
      void notifications.publish({ recipientId: post.userId, actorId: req.userId, kind: 'POST_LIKE',
        sourceKey: `post-like:${post.id}:${req.userId}`, title: 'Sua publicação recebeu uma curtida',
        body: 'Alguém curtiu sua publicação.', href: `/perfil.html?id=${encodeURIComponent(post.userId)}#post-${post.id}`,
        io: req.app.get('io') }).catch(error => console.error('Falha na notificação de curtida:', error));
    }
    res.json({ liked: true, awarded: Boolean(result?.gainedXp) });
  } catch (e) { console.error(e); res.status(500).json({ message: 'Não foi possível curtir.' }); }
});

// Quem curtiu a publicação (mais recentes primeiro), de 30 em 30.
const LIKES_PAGE = 30;
router.get('/posts/:id/likes', async (req, res) => {
  try {
    const post = await socialFeed.visiblePost(req.userId, req.params.id);
    if (!post) return res.status(404).json({ message: 'Publicação não encontrada.' });
    const cursor = typeof req.query.cursor === 'string' && req.query.cursor.length <= 100 ? req.query.cursor : null;
    const where = { postId: post.id, user: socialFeed.noBlock(req.userId) };
    const [likes, total] = await Promise.all([
      prisma.postLike.findMany({ where, orderBy: [{ createdAt: 'desc' }, { userId: 'asc' }], take: LIKES_PAGE + 1,
        ...(cursor ? { cursor: { postId_userId: { postId: post.id, userId: cursor } }, skip: 1 } : {}),
        select: { createdAt: true, user: { select: { id: true, username: true, avatar: true, level: true } } } }),
      prisma.postLike.count({ where }),
    ]);
    const page = likes.slice(0, LIKES_PAGE);
    res.json({ total, users: page.map(like => ({ ...like.user, likedAt: like.createdAt })),
      nextCursor: likes.length > LIKES_PAGE ? page.at(-1).user.id : null });
  } catch (error) {
    console.error('Erro ao listar curtidas:', error);
    res.status(500).json({ message: 'Não foi possível carregar as curtidas.' });
  }
});

router.post('/posts/:id/feature', async (req, res) => {
  try {
    const post = await socialFeed.visiblePost(req.userId, req.params.id);
    if (!post) return res.status(404).json({ message: 'Publicação não encontrada.' });
    const moderator = post.roomId && await prisma.roomMember.findUnique({
      where: { userId_roomId: { userId: req.userId, roomId: post.roomId } },
      select: { role: true },
    });
    if (!await isSiteAdmin(req.userId) && !['OWNER', 'CO_ADMIN'].includes(moderator?.role))
      return res.status(403).json({ message: 'Apenas moderadores desta comunidade podem destacar.' });
    const result = await prisma.$transaction(async tx => {
      const user = await reputation.locked(tx, post.userId);
      const updated = await tx.post.updateMany({ where: { id: post.id, featuredAt: null }, data: { featuredAt: new Date(), featuredById: req.userId } });
      if (!updated.count) return null;
      return reputation.award(tx, user, 20, 'POST_FEATURED', `feature:${post.id}`);
    });
    if (result) {
      notify(req, post.userId, result, 'POST_FEATURED');
      void notifications.publish({ recipientId: post.userId, actorId: req.userId, kind: 'POST_FEATURED',
        sourceKey: `post-feature:${post.id}`, title: 'Publicação em destaque',
        body: 'Um moderador destacou sua publicação.', href: `/perfil.html?id=${encodeURIComponent(post.userId)}#post-${post.id}`,
        io: req.app.get('io') }).catch(error => console.error('Falha na notificação de destaque:', error));
    }
    res.json({ featured: true, awarded: Boolean(result?.gainedXp) });
  } catch (e) { console.error(e); res.status(500).json({ message: 'Não foi possível destacar.' }); }
});

router.delete('/posts/:id', async (req, res) => {
  try {
    if (!await isSiteAdmin(req.userId)) return res.status(403).json({ message: 'Apenas a administração geral pode excluir publicações.' });
    const deleted = await prisma.post.deleteMany({ where: { id: req.params.id } });
    if (!deleted.count) return res.status(404).json({ message: 'Publicação não encontrada.' });
    res.json({ deleted: true });
  } catch (error) {
    console.error('Erro ao excluir publicação:', error);
    res.status(500).json({ message: 'Não foi possível excluir a publicação.' });
  }
});

module.exports = router;
