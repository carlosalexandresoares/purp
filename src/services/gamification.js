const prisma = require('../database/prisma');
const reputation = require('./reputation');
const notifications = require('./notifications');

const direct = require('./direct');

const DAILY_COIN_CAP = 80;
// Temporada mensal: XP ganho no mês libera níveis com moedas; o último dá um título exclusivo.
const SEASON_TIERS = [
  { tier: 1, xp: 100, coins: 10 }, { tier: 2, xp: 250, coins: 15 }, { tier: 3, xp: 500, coins: 20 },
  { tier: 4, xp: 900, coins: 25 }, { tier: 5, xp: 1400, coins: 30 }, { tier: 6, xp: 2000, coins: 50, itemId: 'title-season-champion' },
];
const STREAK_BONUS_EVERY = 7;
const STREAK_BONUS_COINS = 10;
const MAX_FEATURED = 3;
const problem = (message, status = 400) => Object.assign(new Error(message), { status });
const WEEKLY_COIN_CAP = 250;
const syncRunning = new Map();

function period(now = new Date()) {
  const day = reputation.dayKey(now);
  const monday = new Date(`${day}T00:00:00.000Z`);
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
  const week = monday.toISOString().slice(0, 10);
  const next = new Date(monday); next.setUTCDate(next.getUTCDate() + 7);
  const localWindow = key => new Date(`${key}T03:00:00.000Z`);
  const dayStart = localWindow(day);
  return { day, week, dayStart, dayEnd: new Date(dayStart.getTime() + 86400000),
    weekStart: localWindow(week), weekEnd: localWindow(next.toISOString().slice(0, 10)),
    dayDate: new Date(`${day}T00:00:00.000Z`),
    weekDate: new Date(`${week}T00:00:00.000Z`),
    nextWeekDate: next };
}

// Todas as contagens de conquistas e missões numa consulta só (uma ida ao banco em vez de 19).
// Datas vão como texto e são convertidas no SQL para comparar exatamente como o Prisma grava (UTC, sem fuso).
const ts = date => date.toISOString().slice(0, 23).replace('T', ' ');
async function counters(userId, now = new Date(), db = prisma) {
  const p = period(now);
  const nextWeek = p.nextWeekDate.toISOString().slice(0, 10);
  const [row] = await db.$queryRaw`SELECT
    (SELECT COUNT(*) FROM "XpEvent" WHERE "userId" = ${userId} AND "reason" = 'MESSAGE_SENT')::int AS "messages",
    (SELECT COUNT(*) FROM "Post" WHERE "userId" = ${userId} AND "sharedPostId" IS NULL)::int AS "posts",
    (SELECT COUNT(*) FROM "Room" WHERE "ownerId" = ${userId})::int AS "rooms",
    (SELECT MAX("streak") FROM "Checkin" WHERE "userId" = ${userId})::int AS "longest",
    (SELECT COUNT(*) FROM "PostLike" l JOIN "Post" p ON p."id" = l."postId" WHERE p."userId" = ${userId})::int AS "likesReceived",
    (SELECT COUNT(*) FROM "LiveSession" WHERE "hostId" = ${userId} AND "status" = 'ENDED')::int AS "hosted",
    (SELECT COUNT(*) FROM "EventParticipant" WHERE "userId" = ${userId} AND "attendedAt" IS NOT NULL)::int AS "attended",
    (SELECT "level" FROM "User" WHERE "id" = ${userId})::int AS "level",
    (SELECT COUNT(*) FROM "Story" WHERE "userId" = ${userId})::int AS "stories",
    (SELECT COUNT(*) FROM "CoinTransaction" WHERE "userId" = ${userId} AND "reason" = 'GIFT')::int AS "gifts",
    (SELECT COUNT(*) FROM "SeasonClaim" WHERE "userId" = ${userId} AND "tier" = ${SEASON_TIERS.length})::int AS "seasons",
    (SELECT COUNT(*) FROM "Checkin" WHERE "userId" = ${userId} AND "day" = ${p.day}::date)::int AS "dailyCheckins",
    (SELECT COUNT(*) FROM "Checkin" WHERE "userId" = ${userId} AND "day" >= ${p.week}::date AND "day" < ${nextWeek}::date)::int AS "weeklyCheckins",
    (SELECT COUNT(*) FROM "XpEvent" WHERE "userId" = ${userId} AND "reason" = 'MESSAGE_SENT'
      AND "createdAt" >= ${ts(p.dayStart)}::timestamp AND "createdAt" < ${ts(p.dayEnd)}::timestamp)::int AS "dailyMessages",
    (SELECT COUNT(*) FROM "Post" WHERE "userId" = ${userId} AND "sharedPostId" IS NULL
      AND "createdAt" >= ${ts(p.dayStart)}::timestamp AND "createdAt" < ${ts(p.dayEnd)}::timestamp)::int AS "dailyPosts",
    (SELECT COUNT(*) FROM "Post" WHERE "userId" = ${userId} AND "sharedPostId" IS NULL
      AND "createdAt" >= ${ts(p.weekStart)}::timestamp AND "createdAt" < ${ts(p.weekEnd)}::timestamp)::int AS "weeklyPosts",
    (SELECT COUNT(*) FROM "PostLike" WHERE "userId" = ${userId}
      AND "createdAt" >= ${ts(p.dayStart)}::timestamp AND "createdAt" < ${ts(p.dayEnd)}::timestamp)::int AS "dailyLikes",
    (SELECT COUNT(*) FROM "MissionClaim" c JOIN "Mission" m ON m."id" = c."missionId" WHERE c."userId" = ${userId}
      AND c."periodKey" >= ${p.week} AND c."periodKey" <= ${p.day} AND m."cadence" = 'DAILY')::int AS "dailyClaims",
    (SELECT COUNT(*) FROM "EventParticipant" WHERE "userId" = ${userId}
      AND "attendedAt" >= ${ts(p.weekStart)}::timestamp AND "attendedAt" < ${ts(p.weekEnd)}::timestamp)::int AS "weeklyEvents"`;
  if (row.level === null) throw new Error('Usuário não encontrado.');
  return { period: p, row };
}
const metricValues = row => ({ MESSAGES: row.messages, POSTS: row.posts, ROOMS: row.rooms, CHECKIN_STREAK: row.longest || 0,
  LIKES_RECEIVED: row.likesReceived, HOSTED_PROJECTIONS: row.hosted, EVENTS_ATTENDED: row.attended, LEVEL: row.level,
  STORIES: row.stories, GIFTS_SENT: row.gifts, SEASON_COMPLETE: row.seasons });
const missionValues = row => ({
  DAILY: { CHECKINS: row.dailyCheckins, MESSAGES: row.dailyMessages, POSTS: row.dailyPosts, LIKES_GIVEN: row.dailyLikes },
  WEEKLY: { CHECKINS: row.weeklyCheckins, POSTS: row.weeklyPosts, DAILY_CLAIMS: row.dailyClaims, EVENTS_ATTENDED: row.weeklyEvents },
});
async function metrics(userId, db = prisma) { return metricValues((await counters(userId, new Date(), db)).row); }
async function missionProgress(userId, now = new Date(), db = prisma) {
  const { period: p, row } = await counters(userId, now, db);
  return { period: p, values: missionValues(row) };
}

// Registra as conquistas com meta atingida (menos as já conhecidas) e avisa a pessoa. Devolve as criadas.
async function unlockAchievements(userId, catalog, values, io, knownIds) {
  const eligible = catalog.filter(item => (values[item.metric] || 0) >= item.target && !knownIds?.has(item.id));
  const created = eligible.length ? await prisma.userAchievement.createManyAndReturn({
    data: eligible.map(item => ({ userId, achievementId: item.id })), skipDuplicates: true,
  }) : [];
  const byId = new Map(catalog.map(item => [item.id, item]));
  for (const unlocked of created) {
    const achievement = byId.get(unlocked.achievementId);
    void notifications.publish({ recipientId: userId, kind: 'ACHIEVEMENT_UNLOCKED',
      sourceKey: `achievement:${userId}:${achievement.id}`, title: 'Conquista desbloqueada',
      body: `${achievement.medal} ${achievement.title}`, href: '/gamification.html', io,
    }).catch(error => console.error('Falha na notificação de conquista:', error));
  }
  return created;
}

async function syncAchievements(userId, io) {
  if (syncRunning.has(userId)) return syncRunning.get(userId);
  const task = (async () => {
    const [catalog, values] = await Promise.all([prisma.achievement.findMany({ orderBy: { target: 'asc' } }), metrics(userId)]);
    await unlockAchievements(userId, catalog, values, io);
    return values;
  })().finally(() => syncRunning.delete(userId));
  syncRunning.set(userId, task);
  return task;
}

async function missionValue(userId, mission, current, db) {
  const daily = mission.cadence === 'DAILY';
  if (mission.metric === 'CHECKINS') return db.checkin.count({ where: { userId,
    day: daily ? current.dayDate : { gte: current.weekDate, lt: current.nextWeekDate } } });
  if (mission.metric === 'MESSAGES') return db.xpEvent.count({ where: { userId, reason: 'MESSAGE_SENT',
    createdAt: { gte: current.dayStart, lt: current.dayEnd } } });
  if (mission.metric === 'POSTS') return db.post.count({ where: { userId, sharedPostId: null,
    createdAt: { gte: daily ? current.dayStart : current.weekStart,
      lt: daily ? current.dayEnd : current.weekEnd } } });
  if (mission.metric === 'LIKES_GIVEN') return db.postLike.count({ where: { userId,
    createdAt: { gte: current.dayStart, lt: current.dayEnd } } });
  if (mission.metric === 'DAILY_CLAIMS') return db.missionClaim.count({ where: { userId,
    periodKey: { gte: current.week, lte: current.day }, mission: { cadence: 'DAILY' } } });
  if (mission.metric === 'EVENTS_ATTENDED') return db.eventParticipant.count({ where: { userId,
    attendedAt: { gte: current.weekStart, lt: current.weekEnd } } });
  return 0;
}

async function overview(userId, io) {
  const now = new Date();
  const current = period(now);
  const [{ row }, user, achievements, unlocked, missions, claims, catalog, inventory, transactions] = await Promise.all([
    counters(userId, now),
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, coinBalance: true } }),
    prisma.achievement.findMany({ orderBy: [{ target: 'asc' }, { id: 'asc' }] }),
    prisma.userAchievement.findMany({ where: { userId }, select: { achievementId: true, unlockedAt: true, coinsClaimedAt: true, featured: true } }),
    prisma.mission.findMany({ where: { active: true }, orderBy: [{ cadence: 'asc' }, { id: 'asc' }] }),
    prisma.missionClaim.findMany({ where: { userId, periodKey: { in: [current.day, current.week] } },
      select: { missionId: true, periodKey: true, claimedAt: true } }),
    prisma.cosmeticItem.findMany({ where: { active: true }, orderBy: [{ type: 'asc' }, { price: 'asc' }] }),
    prisma.userInventory.findMany({ where: { userId }, select: { itemId: true, equipped: true, acquiredAt: true,
      item: { select: { id: true, type: true, title: true, description: true, rarity: true, cssToken: true, price: true } } } }),
    prisma.coinTransaction.findMany({ where: { userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 20, select: { id: true, amount: true, balanceAfter: true, reason: true, createdAt: true } }),
  ]);
  const values = metricValues(row);
  const missionCounts = missionValues(row);
  const byAchievement = new Map(unlocked.map(item => [item.achievementId, item]));
  // Conquistas cuja meta acabou de ser atingida são registradas antes da resposta (só quando existem).
  for (const created of await unlockAchievements(userId, achievements, values, io, new Set(byAchievement.keys())))
    byAchievement.set(created.achievementId, created);
  // Se outra parte do servidor registrou a conquista ao mesmo tempo, ela não volta acima: relê só essas.
  const missing = achievements.filter(item => (values[item.metric] || 0) >= item.target && !byAchievement.has(item.id)).map(item => item.id);
  if (missing.length) for (const row of await prisma.userAchievement.findMany({ where: { userId, achievementId: { in: missing } },
    select: { achievementId: true, unlockedAt: true, coinsClaimedAt: true, featured: true } })) byAchievement.set(row.achievementId, row);
  const claimed = new Set(claims.map(item => `${item.missionId}:${item.periodKey}`));
  const owned = new Map(inventory.map(item => [item.itemId, item]));
  return {
    balance: user.coinBalance, day: current.day, week: current.week,
    limits: { daily: DAILY_COIN_CAP, weekly: WEEKLY_COIN_CAP },
    // Conquistas secretas aparecem só como "???" até serem desbloqueadas.
    achievements: achievements.map(item => {
      const unlock = byAchievement.get(item.id);
      const base = item.secret && !unlock ? { ...item, title: 'Conquista secreta', description: 'Continue explorando o Purp para descobrir.',
        medal: '❔', target: 1, progress: 0 } : { ...item, progress: Math.min(item.target, values[item.metric] || 0) };
      return { ...base, unlockedAt: unlock?.unlockedAt || null, coinsClaimedAt: unlock?.coinsClaimedAt || null, featured: unlock?.featured || false };
    }),
    missions: missions.map(item => { const periodKey = item.cadence === 'DAILY' ? current.day : current.week;
      return { ...item, periodKey, progress: Math.min(item.target, missionCounts[item.cadence][item.metric] || 0),
        claimed: claimed.has(`${item.id}:${periodKey}`) }; }),
    catalog: catalog.map(item => ({ ...item, owned: owned.has(item.id), equipped: owned.get(item.id)?.equipped || false })),
    inventory,
    transactions,
  };
}

async function lockedUser(tx, userId) {
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
  return tx.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, coinBalance: true } });
}

async function credit(tx, user, amount, reason, sourceKey, now = new Date(), { capped = true } = {}) {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('Recompensa inválida.');
  if (!capped) {
    const balanceAfter = user.coinBalance + amount;
    await tx.user.update({ where: { id: user.id }, data: { coinBalance: balanceAfter } });
    await tx.coinTransaction.create({ data: { userId: user.id, amount, balanceAfter, reason, sourceKey, createdAt: now } });
    return balanceAfter;
  }
  const p = period(now);
  const [daily, weekly] = await Promise.all([
    tx.coinTransaction.aggregate({ where: { userId: user.id, amount: { gt: 0 },
      createdAt: { gte: p.dayStart, lt: p.dayEnd } }, _sum: { amount: true } }),
    tx.coinTransaction.aggregate({ where: { userId: user.id, amount: { gt: 0 },
      createdAt: { gte: p.weekStart, lt: p.weekEnd } }, _sum: { amount: true } }),
  ]);
  if ((daily._sum.amount || 0) + amount > DAILY_COIN_CAP ||
    (weekly._sum.amount || 0) + amount > WEEKLY_COIN_CAP) {
    const error = new Error('Limite de moedas atingido. Resgate a recompensa no próximo período.');
    error.status = 409; throw error;
  }
  const balanceAfter = user.coinBalance + amount;
  await tx.user.update({ where: { id: user.id }, data: { coinBalance: balanceAfter } });
  await tx.coinTransaction.create({ data: { userId: user.id, amount, balanceAfter, reason, sourceKey, createdAt: now } });
  return balanceAfter;
}

async function claimMission(userId, missionId) {
  return prisma.$transaction(async tx => {
    const user = await lockedUser(tx, userId);
    const mission = await tx.mission.findUnique({ where: { id: missionId } });
    if (!mission?.active) { const error = new Error('Missão indisponível.'); error.status = 404; throw error; }
    const current = period();
    const periodKey = mission.cadence === 'DAILY' ? current.day : current.week;
    const key = { userId_missionId_periodKey: { userId, missionId, periodKey } };
    if (await tx.missionClaim.findUnique({ where: key })) {
      const error = new Error('Missão já coletada.'); error.status = 409; throw error;
    }
    if ((await missionValue(userId, mission, current, tx)) < mission.target) {
      const error = new Error('Missão ainda não concluída.'); error.status = 409; throw error;
    }
    const balance = await credit(tx, user, mission.coinReward, 'MISSION',
      `mission:${userId}:${missionId}:${periodKey}`);
    await tx.missionClaim.create({ data: { userId, missionId, periodKey } });
    return { claimed: true, balance };
  }, { maxWait: 10000, timeout: 30000 });
}

async function claimAchievement(userId, achievementId) {
  return prisma.$transaction(async tx => {
    const user = await lockedUser(tx, userId);
    const unlock = await tx.userAchievement.findUnique({ where: {
      userId_achievementId: { userId, achievementId } }, include: { achievement: true } });
    if (!unlock) { const error = new Error('Conquista ainda bloqueada.'); error.status = 404; throw error; }
    if (unlock.coinsClaimedAt) { const error = new Error('Recompensa já coletada.'); error.status = 409; throw error; }
    const balance = unlock.achievement.coinReward > 0 ? await credit(tx, user,
      unlock.achievement.coinReward, 'ACHIEVEMENT', `achievement:${userId}:${achievementId}`) : user.coinBalance;
    await tx.userAchievement.update({ where: { userId_achievementId: { userId, achievementId } },
      data: { coinsClaimedAt: new Date() } });
    return { claimed: true, balance };
  }, { maxWait: 10000, timeout: 30000 });
}

async function purchase(userId, itemId) {
  return prisma.$transaction(async tx => {
    const user = await lockedUser(tx, userId);
    const item = await tx.cosmeticItem.findUnique({ where: { id: itemId } });
    if (!item?.active) { const error = new Error('Item indisponível.'); error.status = 404; throw error; }
    if (await tx.userInventory.findUnique({ where: { userId_itemId: { userId, itemId } } })) {
      const error = new Error('Item já adquirido.'); error.status = 409; throw error;
    }
    if (user.coinBalance < item.price) { const error = new Error('Saldo insuficiente.'); error.status = 409; throw error; }
    const balance = user.coinBalance - item.price;
    await tx.user.update({ where: { id: userId }, data: { coinBalance: balance } });
    await tx.userInventory.create({ data: { userId, itemId } });
    await tx.coinTransaction.create({ data: { userId, amount: -item.price, balanceAfter: balance,
      reason: 'PURCHASE', sourceKey: `purchase:${userId}:${itemId}` } });
    return { purchased: true, balance };
  }, { maxWait: 10000, timeout: 30000 });
}

async function equip(userId, itemId, equipped) {
  return prisma.$transaction(async tx => {
    await lockedUser(tx, userId);
    const owned = await tx.userInventory.findUnique({ where: { userId_itemId: { userId, itemId } },
      include: { item: true } });
    if (!owned) { const error = new Error('Item não adquirido.'); error.status = 404; throw error; }
    if (equipped) await tx.userInventory.updateMany({ where: { userId,
      item: { is: { type: owned.item.type } }, equipped: true }, data: { equipped: false } });
    await tx.userInventory.update({ where: { userId_itemId: { userId, itemId } }, data: { equipped } });
    return { equipped };
  }, { maxWait: 10000, timeout: 30000 });
}

// Pessoas para a lista do presente: sem busca, quem a pessoa segue; com busca, qualquer nome que combine,
// com quem ela segue primeiro. Bloqueios nos dois sentidos ficam fora, e quem já tem o item vem marcado.
async function giftRecipients(userId, itemId, query) {
  const search = typeof query === 'string' ? query.trim().replace(/^@/, '').slice(0, 30) : '';
  const [following, blocks] = await Promise.all([
    prisma.follow.findMany({ where: { followerId: userId }, select: { followedId: true } }),
    prisma.userBlock.findMany({ where: { OR: [{ blockerId: userId }, { blockedId: userId }] }, select: { blockerId: true, blockedId: true } }),
  ]);
  const followed = new Set(following.map(row => row.followedId));
  const hidden = [userId, ...blocks.flatMap(row => [row.blockerId, row.blockedId]).filter(id => id !== userId)];
  const select = { id: true, username: true, avatar: true };
  let users;
  if (search) {
    const where = { username: { contains: search, mode: 'insensitive' }, id: { notIn: hidden } };
    const [mine, others] = await Promise.all([
      prisma.user.findMany({ where: { ...where, id: { in: [...followed], notIn: hidden } }, select, orderBy: { username: 'asc' }, take: 20 }),
      prisma.user.findMany({ where: { ...where, id: { notIn: [...hidden, ...followed] } }, select, orderBy: { username: 'asc' }, take: 20 }),
    ]);
    users = [...mine, ...others].slice(0, 20);
  } else {
    users = (await prisma.follow.findMany({ where: { followerId: userId, followedId: { notIn: hidden } },
      orderBy: { createdAt: 'desc' }, take: 50, select: { followed: { select } } })).map(row => row.followed);
  }
  const owners = itemId && users.length ? new Set((await prisma.userInventory.findMany({
    where: { itemId: String(itemId), userId: { in: users.map(user => user.id) } }, select: { userId: true } })).map(row => row.userId)) : new Set();
  return { users: users.map(user => ({ ...user, following: followed.has(user.id), hasItem: owners.has(user.id) })) };
}

// Presenteia outra pessoa com um item da loja, pago com as moedas de quem presenteia.
async function gift(userId, itemId, recipientName, io) {
  const name = typeof recipientName === 'string' ? recipientName.trim().replace(/^@/, '') : '';
  if (!name || name.length > 30) throw problem('Informe o nome de usuário de quem vai receber.');
  const recipient = await prisma.user.findFirst({ where: { username: { equals: name, mode: 'insensitive' } }, select: { id: true, username: true } });
  if (!recipient) throw problem('Usuário não encontrado.', 404);
  if (recipient.id === userId) throw problem('Para você mesmo, use “Comprar”.');
  if (await direct.blocked(userId, recipient.id)) throw problem('Não é possível presentear esta pessoa.', 403);
  const result = await prisma.$transaction(async tx => {
    const user = await lockedUser(tx, userId);
    const item = await tx.cosmeticItem.findUnique({ where: { id: itemId } });
    if (!item?.active) throw problem('Item indisponível.', 404);
    if (await tx.userInventory.findUnique({ where: { userId_itemId: { userId: recipient.id, itemId } } }))
      throw problem(`${recipient.username} já tem este item.`, 409);
    if (user.coinBalance < item.price) throw problem('Saldo insuficiente.', 409);
    const balance = user.coinBalance - item.price;
    await tx.user.update({ where: { id: userId }, data: { coinBalance: balance } });
    await tx.userInventory.create({ data: { userId: recipient.id, itemId } });
    await tx.coinTransaction.create({ data: { userId, amount: -item.price, balanceAfter: balance,
      reason: 'GIFT', sourceKey: `gift:${userId}:${recipient.id}:${itemId}` } });
    const sender = await tx.user.findUnique({ where: { id: userId }, select: { username: true } });
    return { balance, item, sender };
  }, { maxWait: 10000, timeout: 30000 });
  void notifications.publish({ recipientId: recipient.id, actorId: userId, kind: 'GIFT_RECEIVED',
    sourceKey: `gift:${userId}:${recipient.id}:${itemId}`, title: 'Você ganhou um presente! 🎁',
    body: `${result.sender.username} te deu ${result.item.title}. Equipe no seu inventário.`, href: '/gamification.html#inventory', io,
  }).catch(error => console.error('Falha na notificação de presente:', error));
  void syncAchievements(userId, io).catch(error => console.error('Falha ao conferir conquistas:', error));
  return { gifted: true, balance: result.balance, recipient: recipient.username };
}

function seasonWindow(now = new Date()) {
  const local = new Date(now.getTime() - 3 * 3600000);
  const year = local.getUTCFullYear(); const month = local.getUTCMonth();
  const start = new Date(Date.UTC(year, month, 1, 3)); const end = new Date(Date.UTC(year, month + 1, 1, 3));
  return { key: `${year}-${String(month + 1).padStart(2, '0')}`, start, end };
}

async function season(userId, now = new Date()) {
  const window = seasonWindow(now);
  const [earned, claims] = await Promise.all([
    prisma.xpEvent.aggregate({ where: { userId, amount: { gt: 0 }, createdAt: { gte: window.start, lt: window.end } }, _sum: { amount: true } }),
    prisma.seasonClaim.findMany({ where: { userId, season: window.key }, select: { tier: true } }),
  ]);
  const xp = earned._sum.amount || 0;
  const claimed = new Set(claims.map(item => item.tier));
  return { season: window.key, endsAt: window.end, xp,
    tiers: SEASON_TIERS.map(item => ({ ...item, reached: xp >= item.xp, claimed: claimed.has(item.tier) })) };
}

async function claimSeason(userId, tierNumber, io) {
  const tier = SEASON_TIERS.find(item => item.tier === Number(tierNumber));
  if (!tier) throw problem('Nível da temporada inválido.', 404);
  const current = await season(userId);
  if (current.xp < tier.xp) throw problem('Você ainda não alcançou este nível da temporada.', 409);
  const result = await prisma.$transaction(async tx => {
    const user = await lockedUser(tx, userId);
    if (await tx.seasonClaim.findUnique({ where: { userId_season_tier: { userId, season: current.season, tier: tier.tier } } }))
      throw problem('Recompensa já coletada.', 409);
    await tx.seasonClaim.create({ data: { userId, season: current.season, tier: tier.tier } });
    const balance = await credit(tx, user, tier.coins, 'SEASON', `season:${userId}:${current.season}:${tier.tier}`, new Date(), { capped: false });
    if (tier.itemId && await tx.cosmeticItem.findUnique({ where: { id: tier.itemId }, select: { id: true } }))
      await tx.userInventory.createMany({ data: [{ userId, itemId: tier.itemId }], skipDuplicates: true });
    return { claimed: true, balance, item: tier.itemId || null };
  }, { maxWait: 10000, timeout: 30000 });
  void syncAchievements(userId, io).catch(error => console.error('Falha ao conferir conquistas:', error));
  return result;
}

// Bônus de moedas a cada 7 dias seguidos de check-in. Não conta para o limite diário.
async function streakBonus(userId, streak) {
  if (!streak || streak % STREAK_BONUS_EVERY !== 0) return null;
  return prisma.$transaction(async tx => {
    const user = await lockedUser(tx, userId);
    const key = `streak:${userId}:${period().day}`;
    if (await tx.coinTransaction.findUnique({ where: { sourceKey: key }, select: { id: true } })) return null;
    const balance = await credit(tx, user, STREAK_BONUS_COINS, 'STREAK_BONUS', key, new Date(), { capped: false });
    return { coins: STREAK_BONUS_COINS, balance };
  }, { maxWait: 10000, timeout: 30000 });
}

// Escolhe até 3 conquistas para a vitrine do perfil.
async function feature(userId, achievementId, featured) {
  const unlock = await prisma.userAchievement.findUnique({ where: { userId_achievementId: { userId, achievementId } } });
  if (!unlock) throw problem('Conquista ainda bloqueada.', 404);
  if (featured && !unlock.featured && await prisma.userAchievement.count({ where: { userId, featured: true } }) >= MAX_FEATURED)
    throw problem(`A vitrine mostra até ${MAX_FEATURED} conquistas. Tire uma antes de colocar outra.`, 409);
  await prisma.userAchievement.update({ where: { userId_achievementId: { userId, achievementId } }, data: { featured: Boolean(featured) } });
  return { featured: Boolean(featured) };
}

async function showcase(userId) {
  const [achievements, equipped] = await Promise.all([
    prisma.userAchievement.findMany({ where: { userId }, orderBy: [{ featured: 'desc' }, { unlockedAt: 'desc' }], take: 3,
      select: { unlockedAt: true, achievement: { select: { id: true, title: true, medal: true } } } }),
    prisma.userInventory.findMany({ where: { userId, equipped: true },
      select: { item: { select: { id: true, type: true, title: true, cssToken: true } } } }),
  ]);
  return { achievements, equipped: equipped.map(entry => entry.item) };
}

module.exports = { DAILY_COIN_CAP, WEEKLY_COIN_CAP, SEASON_TIERS, period, metrics, missionProgress, syncAchievements,
  overview, claimMission, claimAchievement, purchase, equip, showcase, gift, giftRecipients, season, seasonWindow, claimSeason, streakBonus, feature };
