require('dotenv').config();
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const prisma = require('../src/database/prisma');
const totp = require('../src/services/totp');
const io = require(path.join(__dirname, '../node_modules/socket.io/client-dist/socket.io.js'));

test('atualização grande: sessões, 2FA, stories, regras de sala, cargos, minijogos, DMs e temporada', {
  skip: process.env.RUN_BIG_UPDATE_LIVE_TESTS !== '1' && 'Defina RUN_BIG_UPDATE_LIVE_TESTS=1 com servidor local e banco migrado',
  timeout: 240000,
}, async () => {
  const base = process.env.BIG_UPDATE_LIVE_URL || 'http://localhost:3000';
  const tag = randomUUID().slice(0, 8);
  const users = [];
  const sockets = [];
  let roomId;
  const legacy = user => jwt.sign({ sub: user.id }, process.env.JWT_SECRET);
  const call = (auth, route, method = 'GET', body) => fetch(`${base}${route}`, { method,
    headers: { Authorization: `Bearer ${typeof auth === 'string' ? auth : legacy(auth)}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}) });
  const json = async response => { const raw = await response.text(); let data; try { data = JSON.parse(raw); } catch { throw new Error(`${response.status} ${response.url}: ${raw.slice(0, 80)}`); }
    assert.ok(response.ok, `${response.status}: ${JSON.stringify(data)}`); return data; };
  const connect = user => new Promise((resolve, reject) => {
    const socket = io(base, { auth: { token: legacy(user) }, transports: ['websocket'], reconnection: false, timeout: 10000 });
    sockets.push(socket);
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
  const waitEvent = (socket, event) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Evento ${event} não recebido.`)), 10000);
    socket.once(event, payload => { clearTimeout(timer); resolve(payload); });
  });
  const send = (socket, message) => new Promise(resolve => socket.emit('chat-message',
    { roomId, message, clientKey: randomUUID() }, resolve));
  try {
    const password = await bcrypt.hash('senha-teste-123', 10);
    for (const name of ['ana', 'bia']) users.push(await prisma.user.create({ data: {
      username: `bu${name}${tag}`, email: `bu-${name}-${tag}@test.invalid`, password,
    } }));
    const [ana, bia] = users;

    // Login cria sessão; encerrar a sessão invalida o token.
    const login = await json(await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ana.email, password: 'senha-teste-123' }) }));
    assert.ok(login.token);
    const sessions = await json(await call(login.token, '/api/auth/sessions'));
    assert.equal(sessions.sessions.length, 1);
    const me = await json(await call(login.token, '/api/auth/me'));
    assert.equal(me.user?.totpEnabled ?? me.totpEnabled, false);

    // 2FA: ligar exige código; login passa a pedir o segundo passo.
    const setup = await json(await call(login.token, '/api/auth/2fa/setup', 'POST'));
    assert.equal((await call(login.token, '/api/auth/2fa/enable', 'POST', { code: '000000' })).status, 400);
    await json(await call(login.token, '/api/auth/2fa/enable', 'POST', { code: totp.codeAt(setup.secret, Math.floor(Date.now() / 30000)) }));
    const step = await json(await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ana.email, password: 'senha-teste-123' }) }));
    assert.equal(step.twoFactorRequired, true);
    assert.ok(!step.token);
    assert.equal((await call(step.ticket, '/api/auth/me')).status, 401, 'o ticket de 2FA não pode servir como token');
    const second = await json(await fetch(`${base}/api/auth/login/2fa`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticket: step.ticket, code: totp.codeAt(setup.secret, Math.floor(Date.now() / 30000)) }) }));
    assert.ok(second.token);
    await json(await call(second.token, '/api/auth/sessions/revoke-others', 'POST'));
    assert.equal((await call(login.token, '/api/auth/me')).status, 401, 'sessão encerrada continua valendo');
    assert.equal((await call(second.token, '/api/auth/me')).status, 200);
    await json(await call(second.token, '/api/auth/logout', 'POST'));
    assert.equal((await call(second.token, '/api/auth/me')).status, 401);

    // Ouvindo agora e exportação.
    assert.equal((await json(await call(bia, '/api/auth/now-playing', 'PATCH', { nowPlaying: 'Lo-fi para estudar' }))).nowPlaying, 'Lo-fi para estudar');
    const exported = await call(bia, '/api/auth/export');
    assert.equal(exported.status, 200);
    assert.match(await exported.text(), /Lo-fi para estudar/);

    // Stories: Bia vê o story público de Ana e marca como visto.
    await prisma.user.update({ where: { id: ana.id }, data: { sessionsValidAfter: null } });
    const story = (await json(await call(ana, '/api/stories', 'POST', { content: 'Meu primeiro story', background: 'ocean' }))).story;
    const seen = await json(await call(bia, `/api/stories/users/${ana.id}`));
    assert.ok(JSON.stringify(seen).includes(story.id));
    await json(await call(bia, `/api/stories/${story.id}/view`, 'POST'));
    const viewers = await json(await call(ana, `/api/stories/${story.id}/viewers`));
    assert.ok(JSON.stringify(viewers).includes(bia.id));
    assert.equal((await call(bia, `/api/stories/${story.id}/viewers`)).status, 403);
    await json(await call(bia, `/api/stories/${story.id}/reply`, 'POST', { content: 'Lindo!' }));
    assert.equal((await call(bia, `/api/stories/${story.id}`, 'DELETE')).status, 404);
    await json(await call(ana, `/api/stories/${story.id}`, 'DELETE'));

    // Sala: regras, cargos, minijogos e palavra bloqueada.
    roomId = (await json(await call(ana, '/api/rooms', 'POST', { name: `Sala ${tag}`, description: 'teste' }))).room.id;
    const rules = await json(await call(ana, `/api/rooms/${roomId}/rules`, 'PATCH', { slowModeSeconds: 30, blockedWords: 'Proibida, Proibida' }));
    assert.equal(rules.blockedWords, 'proibida');
    assert.equal((await call(bia, `/api/rooms/${roomId}/rules`, 'PATCH', { slowModeSeconds: 0 })).status, 403);
    const role = (await json(await call(ana, `/api/rooms/${roomId}/custom-roles`, 'POST', { name: 'Veterano', color: '#FF00AA' }))).role;
    assert.equal(role.color, '#ff00aa');

    const [anaSocket, biaSocket] = [await connect(ana), await connect(bia)];
    anaSocket.emit('join-room', roomId); await waitEvent(anaSocket, 'room-permissions');
    biaSocket.emit('join-room', roomId); await waitEvent(biaSocket, 'room-permissions');
    await json(await call(ana, `/api/rooms/${roomId}/members/${bia.id}/custom-role`, 'PUT', { roleId: role.id }));
    const extras = await json(await call(bia, `/api/rooms/${roomId}/extras`));
    assert.deepEqual(extras.assignments, [{ userId: bia.id, roleId: role.id }]);

    const blocked = await send(biaSocket, 'que palavra PROIBIDA');
    assert.equal(blocked.success, false);
    assert.match(blocked.message, /bloqueada/);
    const incoming = waitEvent(anaSocket, 'chat-message');
    const dice = await send(biaSocket, '/dado 6');
    assert.equal(dice.success, true, JSON.stringify(dice));
    assert.match((await incoming).message, /rolou um dado de 6 lados/);
    const slow = await send(biaSocket, 'outra mensagem');
    assert.equal(slow.success, false);
    assert.match(slow.message, /Modo lento/);
    assert.equal((await send(anaSocket, 'a dona não espera')).success, true);
    assert.equal((await send(anaSocket, 'nem tem modo lento')).success, true);
    const help = await send(anaSocket, '/ajuda');
    assert.match(help.message, /Comandos/);

    // Editar mensagem da sala: só quem escreveu.
    const own = await prisma.message.findFirst({ where: { roomId, userId: ana.id }, orderBy: { createdAt: 'desc' } });
    const edited = waitEvent(biaSocket, 'chat-message-edited');
    await json(await call(ana, `/api/chat/messages/${own.id}`, 'PATCH', { content: 'mensagem editada' }));
    assert.equal((await edited).message, 'mensagem editada');
    assert.equal((await call(bia, `/api/chat/messages/${own.id}`, 'PATCH', { content: 'hack' })).status, 403);

    // DM: edição, temporárias, encaminhamento e exportação.
    const conversation = (await json(await call(ana, '/api/direct/conversations', 'POST', { userId: bia.id }))).conversation;
    const dm = await json(await call(ana, `/api/direct/conversations/${conversation.id}/messages`, 'POST', { content: 'Oi Bia' }));
    const dmId = dm.message?.id || dm.id;
    await json(await call(bia, `/api/direct/conversations/${conversation.id}/request`, 'PATCH', { action: 'accept' }));
    await json(await call(ana, `/api/direct/messages/${dmId}`, 'PATCH', { content: 'Oi Bia, tudo bem?' }));
    assert.equal((await call(bia, `/api/direct/messages/${dmId}`, 'PATCH', { content: 'x' })).status, 403);
    assert.equal((await json(await call(ana, `/api/direct/conversations/${conversation.id}/disappearing`, 'PATCH', { seconds: 3600 }))).seconds, 3600);
    assert.equal((await call(ana, `/api/direct/conversations/${conversation.id}/disappearing`, 'PATCH', { seconds: 7 })).status, 400);
    const temp = await json(await call(ana, `/api/direct/conversations/${conversation.id}/messages`, 'POST', { content: 'some em 1h' }));
    const tempRow = await prisma.directMessage.findUnique({ where: { id: temp.message?.id || temp.id } });
    assert.ok(tempRow.expiresAt && tempRow.expiresAt > new Date());
    const forwarded = await json(await call(ana, '/api/chat/forward', 'POST', {
      source: { kind: 'direct', id: dmId }, targets: [{ kind: 'room', id: roomId }] }));
    assert.equal(forwarded.results[0].success, true, JSON.stringify(forwarded));
    const exportDm = await call(bia, `/api/direct/conversations/${conversation.id}/export`);
    assert.match(await exportDm.text(), /Oi Bia, tudo bem\? \(editada\)/);

    // Temporada, destaque de conquista e presente.
    const season = await json(await call(ana, '/api/gamification/season'));
    assert.equal(season.tiers.length, 6);
    assert.equal((await call(ana, '/api/gamification/season/6/claim', 'POST')).status >= 400, true);
    await prisma.user.update({ where: { id: ana.id }, data: { coinBalance: 500 } });
    const gift = await json(await call(ana, '/api/gamification/items/name-color-gold/gift', 'POST', { username: bia.username }));
    assert.equal(gift.recipient, bia.username);
    assert.ok(await prisma.userInventory.findUnique({ where: { userId_itemId: { userId: bia.id, itemId: 'name-color-gold' } } }));
    assert.equal((await call(ana, '/api/gamification/items/name-color-gold/gift', 'POST', { username: bia.username })).status, 409);

    // Sugestões de pessoas respondem.
    assert.ok(Array.isArray((await json(await call(bia, '/api/people/suggestions'))).suggestions));
  } finally {
    for (const socket of sockets) socket.disconnect();
    if (roomId) await prisma.room.deleteMany({ where: { id: roomId } });
    for (const user of users.reverse()) await prisma.user.deleteMany({ where: { id: user.id } });
    await prisma.$disconnect();
  }
});
