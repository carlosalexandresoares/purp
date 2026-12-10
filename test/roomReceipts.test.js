const test = require('node:test');
const assert = require('node:assert/strict');
const receipts = require('../src/services/roomReceipts');

function fakeIo() {
  const emitted = [];
  return { emitted, to(targets) { return { emit: (event, payload) => emitted.push({ targets: [].concat(targets), event, payload }) }; } };
}

test('estado de leitura exclui a própria conta e informa o total de participantes', async () => {
  const at = new Date('2026-12-10T12:00:00Z');
  const db = { roomMember: {
    count: async args => { assert.deepEqual(args.where, { roomId: 'geral', userId: { not: 'ana' } }); return 3; },
    findMany: async args => { assert.deepEqual(args.where.userId, { not: 'ana' }); return [{ userId: 'bia', lastReadAt: at }]; },
  } };
  assert.deepEqual(await receipts.readState('geral', 'ana', db),
    { roomId: 'geral', memberCount: 3, reads: [{ userId: 'bia', readAt: at.toISOString() }] });
});

test('leitura avisa só os autores das mensagens novas e grava a marca', async () => {
  const now = new Date('2026-12-10T12:00:00Z');
  const previous = new Date('2026-12-10T11:00:00Z');
  let saved; let query;
  const db = {
    roomMember: { findUnique: async () => ({ lastReadAt: previous }), update: async args => { saved = args; } },
    message: { findFirst: async () => ({ createdAt: new Date('2026-12-10T11:59:00Z') }),
      findMany: async args => { query = args; return [{ userId: 'ana' }, { userId: 'caio' }]; } },
  };
  const io = fakeIo();
  const result = await receipts.markRead(io, 'geral', 'bia', db, now);
  assert.deepEqual(result, { updated: true, authors: ['ana', 'caio'] });
  assert.deepEqual(query.where.createdAt, { gt: previous, lte: now });
  assert.deepEqual(query.where.userId, { not: 'bia' });
  assert.deepEqual(saved.data, { lastReadAt: now });
  assert.deepEqual(io.emitted, [{ targets: ['user:ana', 'user:caio'], event: 'chat-read',
    payload: { roomId: 'geral', userId: 'bia', readAt: now.toISOString() } }]);
});

test('leituras repetidas em menos de 1 s e não participantes são ignoradas', async () => {
  const now = new Date('2026-12-10T12:00:00Z');
  const io = fakeIo();
  const recent = { roomMember: { findUnique: async () => ({ lastReadAt: new Date(now - 200) }) } };
  assert.equal((await receipts.markRead(io, 'geral', 'bia', recent, now)).updated, false);
  const outsider = { roomMember: { findUnique: async () => null } };
  assert.equal((await receipts.markRead(io, 'geral', 'bia', outsider, now)).updated, false);
  assert.equal(io.emitted.length, 0);
});

test('primeira leitura considera no máximo os últimos 7 dias', async () => {
  const now = new Date('2026-12-10T12:00:00Z');
  let query;
  const db = {
    roomMember: { findUnique: async () => ({ lastReadAt: null }), update: async () => {} },
    message: { findFirst: async () => null, findMany: async args => { query = args; return []; } },
  };
  const io = fakeIo();
  await receipts.markRead(io, 'geral', 'bia', db, now);
  assert.equal(query.where.createdAt.gt.toISOString(), '2026-12-03T12:00:00.000Z');
  assert.equal(io.emitted.length, 0);
});

test('marca de leitura da sala acompanha a mensagem mais nova se o relógio do banco estiver adiantado', async () => {
  const now = new Date('2026-12-10T12:00:00.000Z');
  const ahead = new Date('2026-12-10T12:00:00.300Z');
  let saved; let query;
  const db = {
    roomMember: { findUnique: async () => ({ lastReadAt: null }), update: async args => { saved = args; } },
    message: { findFirst: async () => ({ createdAt: ahead }), findMany: async args => { query = args; return [{ userId: 'ana' }]; } },
  };
  const io = fakeIo();
  await receipts.markRead(io, 'sala', 'bia', db, now);
  assert.deepEqual(query.where.createdAt.lte, ahead);
  assert.deepEqual(saved.data, { lastReadAt: ahead });
  assert.equal(io.emitted[0].payload.readAt, ahead.toISOString());
});
