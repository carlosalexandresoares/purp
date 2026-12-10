const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');

// Banco simulado em memória: substitui o cliente Prisma antes de carregar as rotas.
const stored = new Map();
let created = 0;
const conversation = { id: 'c1', userAId: 'ana', userBId: 'bia', requesterId: 'ana', status: 'ACTIVE' };
const select = row => ({ ...row, sender: { id: row.senderId, username: row.senderId, avatar: null }, replyTo: null, reactions: [] });
const fakePrisma = {
  user: { findUnique: async ({ where }) => ({ id: where.id, directPrivacy: 'EVERYONE' }) },
  userBlock: { findFirst: async () => null },
  directConversation: { findUnique: async () => conversation, update: async () => ({}) },
  directSettings: { findUnique: async () => ({ muted: true }) },
  directMessage: {
    findUnique: async ({ where }) => (stored.has(where.clientKey) ? select(stored.get(where.clientKey)) : null),
    count: async () => 0,
    updateMany: async () => ({ count: 0 }),
  },
  async $transaction(run) {
    return run({
      directMessage: { create: async ({ data }) => {
        created += 1;
        const row = { id: `m${created}`, createdAt: new Date(), readAt: null, deletedAt: null, ...data };
        if (data.clientKey) stored.set(data.clientKey, row);
        return select(row);
      } },
      directConversation: { update: async () => ({}) },
    });
  },
};
require.cache[path.join(__dirname, '../src/database/prisma.js')] = { exports: fakePrisma, loaded: true,
  id: path.join(__dirname, '../src/database/prisma.js') };
process.env.JWT_SECRET ||= 'test-secret';
const routes = require('../src/routes/directRoutes');

test('reenvio com o mesmo clientKey não duplica a mensagem', async () => {
  const emitted = [];
  const io = { to() { return this; }, emit: (event, payload) => emitted.push({ event, payload }),
    sockets: { adapter: { rooms: new Map() }, sockets: new Map() } };
  const app = express(); app.use(express.json()); app.use('/api/direct', routes); app.set('io', io);
  const server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  try {
    const send = body => fetch(`http://127.0.0.1:${server.address().port}/api/direct/conversations/c1/messages`, {
      method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json',
        Authorization: `Bearer ${jwt.sign({ sub: 'ana' }, process.env.JWT_SECRET)}` } });
    const first = await send({ content: 'Oi', clientKey: 'chave-teste-123' });
    assert.equal(first.status, 201);
    const firstMessage = (await first.json()).message;
    assert.equal(firstMessage.clientKey, 'chave-teste-123');
    const again = await send({ content: 'Oi', clientKey: 'chave-teste-123' });
    assert.equal(again.status, 200);
    assert.equal((await again.json()).message.id, firstMessage.id);
    assert.equal(created, 1);
    assert.equal(emitted.filter(item => item.event === 'direct-message').length, 1);
    assert.equal(emitted[0].payload.clientKey, 'chave-teste-123');
    assert.equal((await send({ content: 'Oi', clientKey: 'curta' })).status, 400);
    assert.equal((await send({ content: 'Sem chave' })).status, 201);
    assert.equal(created, 2);
  } finally { server.close(); }
});
