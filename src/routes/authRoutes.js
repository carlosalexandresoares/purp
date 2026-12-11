const express = require("express");

const router = express.Router();

const authController = require("../controllers/authController");
const authMiddleware = require("../middleware/authMiddleware");
const multer = require('multer');
const prisma = require('../database/prisma');
const bcrypt = require('bcrypt');
const media = require('../services/chatMedia');
const sessions = require('../services/sessions');
const totp = require('../services/totp');
const antiSpam = require('../services/antiSpam');

const imageUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 2 } })
  .fields([{ name: 'avatarFile', maxCount: 1 }, { name: 'bannerFile', maxCount: 1 }]);
function acceptImages(req, res, next) {
  imageUpload(req, res, error => {
    if (!error) return next();
    const message = error.code === 'LIMIT_FILE_SIZE' ? 'A imagem deve ter no máximo 5 MB.' : 'Envio de imagem inválido.';
    return res.status(400).json({ message });
  });
}

router.get('/media/:userId/:kind', async (req, res) => {
  if (!['avatar', 'banner'].includes(req.params.kind)) return res.sendStatus(404);
  try {
    const image = await prisma.userImage.findUnique({
      where: { userId_kind: { userId: req.params.userId, kind: req.params.kind } },
      select: { data: true, mimeType: true },
    });
    if (!image) return res.sendStatus(404);
    res.set({ 'Content-Type': image.mimeType, 'Content-Disposition': 'inline',
      'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=60' });
    return res.send(Buffer.from(image.data));
  } catch (error) {
    console.error('Erro ao carregar imagem do perfil:', error);
    return res.sendStatus(500);
  }
});

router.post("/register", authController.register);
router.post("/login", authController.login);
router.post('/login/2fa', authController.loginTwoFactor);

router.get(
  "/me",
  authMiddleware,
  authController.me
);

router.patch(
  "/profile",
  authMiddleware,
  acceptImages,
  authController.updateProfile
);

/* ---------- Dispositivos conectados ---------- */
router.get('/sessions', authMiddleware, async (req, res) => {
  try {
    const list = await sessions.list(req.userId);
    res.json({ sessions: list.map(item => ({ ...item, current: item.id === req.sessionId })), legacyCurrent: !req.sessionId });
  } catch (error) { console.error('Erro ao listar sessões:', error); res.status(500).json({ message: 'Não foi possível carregar os dispositivos.' }); }
});
router.delete('/sessions/:id', authMiddleware, async (req, res) => {
  try {
    if (req.params.id === req.sessionId) return res.status(400).json({ message: 'Para sair deste dispositivo, use “Sair”.' });
    if (!await sessions.revoke(req.userId, req.params.id, req.app.get('io'))) return res.status(404).json({ message: 'Sessão não encontrada.' });
    res.json({ revoked: true });
  } catch (error) { console.error('Erro ao encerrar sessão:', error); res.status(500).json({ message: 'Não foi possível encerrar a sessão.' }); }
});
// Sai de todos os outros aparelhos. Quem ainda usa um token antigo recebe um novo, já com sessão.
router.post('/sessions/revoke-others', authMiddleware, async (req, res) => {
  try {
    await sessions.revokeOthers(req.userId, req.sessionId, req.app.get('io'));
    const renewed = req.sessionId ? null : (await sessions.issueToken(req.userId, req.get('user-agent'))).token;
    res.json({ revoked: true, token: renewed });
  } catch (error) { console.error('Erro ao encerrar sessões:', error); res.status(500).json({ message: 'Não foi possível sair dos outros dispositivos.' }); }
});
router.post('/logout', authMiddleware, async (req, res) => {
  try { if (req.sessionId) await sessions.revoke(req.userId, req.sessionId, null); res.json({ loggedOut: true }); }
  catch (error) { console.error('Erro ao sair:', error); res.status(500).json({ message: 'Não foi possível sair.' }); }
});

/* ---------- Verificação em duas etapas ---------- */
router.post('/2fa/setup', authMiddleware, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.userId }, select: { email: true, totpEnabled: true } });
    if (user.totpEnabled) return res.status(409).json({ message: 'A verificação em duas etapas já está ligada.' });
    const secret = totp.generateSecret();
    await prisma.user.update({ where: { id: req.userId }, data: { totpSecret: secret } });
    res.json({ secret, otpauthUrl: totp.otpauthUrl(secret, user.email) });
  } catch (error) { console.error('Erro ao preparar 2FA:', error); res.status(500).json({ message: 'Não foi possível preparar a verificação.' }); }
});
router.post('/2fa/enable', authMiddleware, async (req, res) => {
  try {
    if (!antiSpam.allowAuth(`2fa-enable:${req.userId}`, 10, 15 * 60000)) return res.status(429).json({ message: 'Muitas tentativas. Aguarde um pouco.' });
    const user = await prisma.user.findUnique({ where: { id: req.userId }, select: { totpSecret: true, totpEnabled: true } });
    if (user.totpEnabled) return res.status(409).json({ message: 'A verificação em duas etapas já está ligada.' });
    if (!user.totpSecret || !totp.verify(user.totpSecret, String(req.body?.code || ''))) return res.status(400).json({ message: 'Código incorreto. Confira a hora do celular e tente de novo.' });
    await prisma.user.update({ where: { id: req.userId }, data: { totpEnabled: true } });
    res.json({ enabled: true });
  } catch (error) { console.error('Erro ao ligar 2FA:', error); res.status(500).json({ message: 'Não foi possível ligar a verificação.' }); }
});
router.post('/2fa/disable', authMiddleware, async (req, res) => {
  try {
    if (!antiSpam.allowAuth(`2fa-disable:${req.userId}`, 10, 15 * 60000)) return res.status(429).json({ message: 'Muitas tentativas. Aguarde um pouco.' });
    const password = req.body?.password;
    if (typeof password !== 'string' || password.length > 200) return res.status(400).json({ message: 'Informe sua senha.' });
    const user = await prisma.user.findUnique({ where: { id: req.userId }, select: { password: true, totpSecret: true, totpEnabled: true } });
    if (!user.totpEnabled) return res.json({ enabled: false });
    if (!await bcrypt.compare(password, user.password) || !totp.verify(user.totpSecret, String(req.body?.code || '')))
      return res.status(403).json({ message: 'Senha ou código incorreto.' });
    await prisma.user.update({ where: { id: req.userId }, data: { totpEnabled: false, totpSecret: null } });
    res.json({ enabled: false });
  } catch (error) { console.error('Erro ao desligar 2FA:', error); res.status(500).json({ message: 'Não foi possível desligar a verificação.' }); }
});

/* ---------- Ouvindo agora ---------- */
router.patch('/now-playing', authMiddleware, async (req, res) => {
  const value = req.body?.nowPlaying;
  if (value !== null && (typeof value !== 'string' || value.trim().length > 120)) return res.status(400).json({ message: 'Use até 120 caracteres.' });
  try {
    const user = await prisma.user.update({ where: { id: req.userId }, data: { nowPlaying: value?.trim() || null }, select: { nowPlaying: true } });
    res.json(user);
  } catch (error) { console.error('Erro ao salvar música:', error); res.status(500).json({ message: 'Não foi possível salvar.' }); }
});

/* ---------- Exportar meus dados ---------- */
router.get('/export', authMiddleware, async (req, res) => {
  try {
    if (!antiSpam.allowAuth(`export:${req.userId}`, 3, 60 * 60000)) return res.status(429).json({ message: 'Você já exportou seus dados há pouco. Tente mais tarde.' });
    const id = req.userId;
    const [profile, posts, comments, roomMessages, directMessages, inventory, coins, achievements, stories] = await Promise.all([
      prisma.user.findUnique({ where: { id }, select: { id: true, username: true, email: true, bio: true, statusText: true,
        nowPlaying: true, xp: true, level: true, coinBalance: true, profileVisibility: true, directPrivacy: true, createdAt: true } }),
      prisma.post.findMany({ where: { userId: id }, orderBy: { createdAt: 'asc' }, select: { id: true, content: true, createdAt: true, roomId: true } }),
      prisma.postComment.findMany({ where: { userId: id }, orderBy: { createdAt: 'asc' }, select: { id: true, postId: true, content: true, createdAt: true } }),
      prisma.message.findMany({ where: { userId: id, deletedAt: null }, orderBy: { createdAt: 'asc' }, take: 20000,
        select: { id: true, type: true, content: true, createdAt: true, editedAt: true, room: { select: { name: true } } } }),
      prisma.directMessage.findMany({ where: { senderId: id, deletedAt: null }, orderBy: { createdAt: 'asc' }, take: 20000,
        select: { id: true, conversationId: true, type: true, content: true, createdAt: true, editedAt: true } }),
      prisma.userInventory.findMany({ where: { userId: id }, select: { itemId: true, acquiredAt: true, equipped: true } }),
      prisma.coinTransaction.findMany({ where: { userId: id }, orderBy: { createdAt: 'asc' }, select: { amount: true, balanceAfter: true, reason: true, createdAt: true } }),
      prisma.userAchievement.findMany({ where: { userId: id }, select: { achievementId: true, unlockedAt: true } }),
      prisma.story.findMany({ where: { userId: id }, select: { id: true, type: true, content: true, createdAt: true, expiresAt: true } }),
    ]);
    const data = { exportedAt: new Date().toISOString(), profile, posts, comments,
      roomMessages: roomMessages.map(({ room, ...message }) => ({ ...message, room: room.name })),
      directMessages, inventory, coins, achievements, stories };
    res.set({ 'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="purp-meus-dados-${new Date().toISOString().slice(0, 10)}.json"` });
    res.send(JSON.stringify(data, null, 2));
  } catch (error) { console.error('Erro ao exportar dados:', error); res.status(500).json({ message: 'Não foi possível exportar seus dados.' }); }
});

router.patch('/privacy', authMiddleware, async (req, res) => {
  if (!['PUBLIC', 'PRIVATE'].includes(req.body?.profileVisibility))
    return res.status(400).json({ message: 'Visibilidade inválida.' });
  try {
    const user = await prisma.user.update({ where: { id: req.userId },
      data: { profileVisibility: req.body.profileVisibility }, select: { profileVisibility: true } });
    res.json({ profileVisibility: user.profileVisibility });
  } catch (error) { console.error('Erro ao atualizar privacidade:', error);
    res.status(500).json({ message: 'Não foi possível atualizar a privacidade.' }); }
});

router.delete('/account', authMiddleware, async (req, res) => {
  try {
    const password = req.body?.password;
    if (typeof password !== 'string' || password.length > 200)
      return res.status(400).json({ message: 'Informe sua senha.' });
    const user = await prisma.user.findUnique({ where: { id: req.userId },
      select: { id: true, password: true, isSiteAdmin: true, ownedRooms: {
        select: { id: true, members: { where: { role: 'CO_ADMIN' },
          orderBy: { joinedAt: 'asc' }, take: 1, select: { userId: true } } } } } });
    if (!user || !await bcrypt.compare(password, user.password))
      return res.status(403).json({ message: 'Senha incorreta.' });
    if (user.isSiteAdmin) return res.status(403).json({ message: 'Transfira a administração geral antes de excluir esta conta.' });
    const lives = await prisma.liveSession.findMany({ where: { hostId: user.id, status: 'ACTIVE' }, select: { roomId: true } });
    for (const live of lives) await req.app.get('endLiveSession')(live.roomId);
    const keys = await prisma.chatAsset.findMany({ where: { ownerId: user.id }, select: { key: true } });
    await prisma.$transaction(async tx => {
      const locked = await tx.$queryRaw`SELECT id, "isSiteAdmin" FROM "User" WHERE id = ${user.id} FOR UPDATE`;
      if (!locked.length || locked[0].isSiteAdmin) throw new Error('ACCOUNT_CHANGED');
      for (const room of user.ownedRooms) {
        const successor = room.members[0]?.userId;
        if (successor) {
          await tx.roomMember.update({ where: { userId_roomId: { userId: successor, roomId: room.id } },
            data: { role: 'OWNER' } });
          await tx.room.update({ where: { id: room.id }, data: { ownerId: successor } });
        } else await tx.room.delete({ where: { id: room.id } });
      }
      await tx.moderationAction.create({ data: { action: 'ACCOUNT_SELF_DELETE', targetType: 'USER',
        targetId: user.id, reason: 'Solicitação confirmada com senha.' } });
      await tx.user.delete({ where: { id: user.id } });
    }, { maxWait: 10000, timeout: 60000 });
    for (const socket of req.app.get('io').sockets.sockets.values()) if (socket.user?.id === user.id) {
      socket.emit('account-deleted', { message: 'Sua conta foi excluída.' }); socket.disconnect(true);
    }
    for (const result of await Promise.allSettled(keys.map(item => media.remove(item.key))))
      if (result.status === 'rejected') console.error('Falha ao remover arquivo da conta excluída:', result.reason);
    res.json({ deleted: true });
  } catch (error) {
    if (error.message === 'ACCOUNT_CHANGED') return res.status(409).json({ message: 'A conta mudou. Tente novamente.' });
    console.error('Erro ao excluir conta:', error);
    res.status(500).json({ message: 'Não foi possível excluir a conta.' });
  }
});

module.exports = router;
