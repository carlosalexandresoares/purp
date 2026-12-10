const test = require('node:test');
const assert = require('node:assert/strict');
const presence = require('../src/services/directPresence');

function fakeIo(onlineUsers = []) {
  const emitted = [];
  const rooms = new Map(onlineUsers.map(id => [`user:${id}`, new Set(['socket'])]));
  return {
    emitted,
    sockets: { adapter: { rooms } },
    to(target) {
      const targets = [].concat(target);
      const chain = { to: next => { targets.push(...[].concat(next)); return chain; },
        emit: (event, payload) => emitted.push({ targets: [...targets], event, payload }) };
      return chain;
    },
  };
}

test('presença: contas invisíveis não revelam online nem visto por último', () => {
  const io = fakeIo(['ana']);
  const seen = new Date('2026-12-10T12:00:00Z');
  assert.deepEqual(presence.view(io, { id: 'ana', presenceStatus: 'ONLINE', lastSeenAt: seen }),
    { online: true, lastSeenAt: seen.toISOString() });
  assert.deepEqual(presence.view(io, { id: 'ana', presenceStatus: 'INVISIBLE', lastSeenAt: seen }),
    { online: false, lastSeenAt: null });
  const other = presence.publicOther(io, { id: 'ana', username: 'ana', presenceStatus: 'INVISIBLE', statusText: 'oi', lastSeenAt: seen });
  assert.equal(other.presenceStatus, null);
  assert.equal(other.statusText, null);
  assert.equal(other.lastSeenAt, null);
  assert.equal(other.online, false);
});

test('presença é enviada só a contatos com conversa ativa e sem bloqueio', async () => {
  const io = fakeIo(['ana']);
  const db = {
    user: { findUnique: async () => ({ id: 'ana', presenceStatus: 'ONLINE', lastSeenAt: null }) },
    directConversation: { findMany: async args => {
      assert.equal(args.where.status, 'ACTIVE');
      return [{ userAId: 'ana', userBId: 'bia' }, { userAId: 'caio', userBId: 'ana' }];
    } },
    userBlock: { findMany: async () => [{ blockerId: 'caio', blockedId: 'ana' }] },
  };
  await presence.broadcast(io, 'ana', db);
  assert.deepEqual(io.emitted, [{ targets: ['user:bia'], event: 'direct-presence',
    payload: { userId: 'ana', online: true, lastSeenAt: null } }]);
});

test('entrega avisa cada remetente com a marca de tempo da conversa', async () => {
  const io = fakeIo();
  const now = new Date('2026-12-10T12:00:00Z');
  let updated;
  const db = { directMessage: {
    findMany: async () => [{ conversationId: 'c1', senderId: 'bia' }, { conversationId: 'c2', senderId: 'caio' }],
    updateMany: async args => { updated = args; return { count: 3 }; },
    aggregate: async () => ({ _max: { createdAt: new Date('2026-12-10T11:59:00Z') } }),
  } };
  assert.equal(await presence.markDelivered(io, 'ana', db, now), 3);
  assert.deepEqual(updated.where.senderId, { not: 'ana' });
  assert.deepEqual(updated.where.createdAt, { lte: now });
  assert.deepEqual(updated.data, { deliveredAt: now });
  assert.deepEqual(io.emitted.map(item => [item.targets, item.payload]), [
    [['user:bia'], { conversationId: 'c1', deliveredAt: now.toISOString() }],
    [['user:caio'], { conversationId: 'c2', deliveredAt: now.toISOString() }],
  ]);
});

test('leitura só emite recibo quando havia mensagens não lidas', async () => {
  const now = new Date('2026-12-10T12:00:00Z');
  const conversation = { id: 'c1', userAId: 'ana', userBId: 'bia' };
  const calls = [];
  const db = count => ({ directMessage: { findFirst: async () => null,
    updateMany: async args => { calls.push(args); return { count: args.data.readAt ? count : 0 }; } } });
  const quiet = fakeIo();
  assert.equal(await presence.markRead(quiet, conversation, 'ana', db(0), now), 0);
  assert.equal(quiet.emitted.length, 0);
  const io = fakeIo();
  assert.equal(await presence.markRead(io, conversation, 'ana', db(2), now), 2);
  assert.deepEqual(io.emitted, [{ targets: ['user:ana', 'user:bia'], event: 'direct-read',
    payload: { conversationId: 'c1', readerId: 'ana', readAt: now.toISOString() } }]);
  assert.deepEqual(calls[0].where.senderId, { not: 'ana' });
});

test('última conexão encerrada grava visto por último e avisa os contatos', async () => {
  const io = fakeIo(['ana']);
  const handlers = {};
  const socket = { user: { id: 'ana' }, on: (event, handler) => { handlers[event] = handler; } };
  let seenUpdate;
  const db = {
    user: { findUnique: async () => ({ id: 'ana', presenceStatus: 'ONLINE', lastSeenAt: new Date() }),
      update: async args => { seenUpdate = args; } },
    directConversation: { findMany: async () => [{ userAId: 'ana', userBId: 'bia' }] },
    userBlock: { findMany: async () => [] },
    directMessage: { findMany: async () => [], updateMany: async () => ({ count: 0 }) },
  };
  presence.attach(io, socket, db);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(io.emitted.at(-1).payload.online, true);
  io.sockets.adapter.rooms.delete('user:ana');
  handlers.disconnect();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(seenUpdate.data.lastSeenAt instanceof Date);
  assert.equal(io.emitted.at(-1).payload.online, false);
});

test('recibos nunca ficam antes da mensagem mais nova quando o relógio do banco está adiantado', async () => {
  const now = new Date('2026-12-10T12:00:00.000Z');
  const ahead = new Date('2026-12-10T12:00:00.250Z');
  const conversation = { id: 'c1', userAId: 'ana', userBId: 'bia' };
  const updates = [];
  const io = fakeIo();
  const db = { directMessage: { findFirst: async () => ({ createdAt: ahead }),
    updateMany: async args => { updates.push(args); return { count: 1 }; } } };
  await presence.markRead(io, conversation, 'ana', db, now);
  assert.deepEqual(updates[0].where.createdAt, { lte: ahead });
  assert.equal(io.emitted[0].payload.readAt, ahead.toISOString());
  const deliveredIo = fakeIo(); let delivered;
  const deliveredDb = { directMessage: { findMany: async () => [{ conversationId: 'c1', senderId: 'bia' }],
    aggregate: async () => ({ _max: { createdAt: ahead } }), updateMany: async args => { delivered = args; return { count: 1 }; } } };
  await presence.markDelivered(deliveredIo, 'ana', deliveredDb, now);
  assert.deepEqual(delivered.data, { deliveredAt: ahead });
  assert.equal(deliveredIo.emitted[0].payload.deliveredAt, ahead.toISOString());
});
