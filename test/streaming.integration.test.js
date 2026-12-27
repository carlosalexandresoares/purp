require('dotenv').config();
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');
const { io } = require('socket.io-client');
const prisma = require('../src/database/prisma');

test('streaming na sala: só o apresentador escolhe, pausa e pula', {
  skip: process.env.RUN_STREAMING_LIVE_TESTS !== '1' &&
    'Defina RUN_STREAMING_LIVE_TESTS=1 com servidor local e banco migrado',
  timeout: 60000,
}, async () => {
  const base = process.env.STREAMING_LIVE_URL || 'http://localhost:3000';
  const tag = randomUUID().slice(0, 8);
  const users = [];
  const sockets = [];
  let roomId;
  const request = (socket, event, payload) => new Promise((resolve, reject) =>
    socket.timeout(8000).emit(event, { roomId, ...payload }, (error, result) => error ? reject(error) : resolve(result)));
  const next = (socket, event) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${event} não chegou`)), 8000);
    socket.once(event, data => { clearTimeout(timer); resolve(data); });
  });
  try {
    for (const name of ['host', 'viewer']) users.push(await prisma.user.create({
      data: { username: `st-${name}-${tag}`, email: `st-${name}-${tag}@test.invalid`, password: 'test' } }));
    const [host, viewer] = users;
    roomId = (await prisma.room.create({ data: { name: `Streaming ${tag}`, ownerId: host.id, members: { create: [
      { userId: host.id, role: 'OWNER' }, { userId: viewer.id, role: 'MEMBER' }] } } })).id;
    for (const user of users) {
      const socket = io(base, { auth: { token: jwt.sign({ sub: user.id }, process.env.JWT_SECRET) },
        transports: ['websocket'], reconnection: false });
      sockets.push(socket);
      await next(socket, 'connect');
      const joined = next(socket, 'room-permissions');
      socket.emit('join-room', roomId);
      await joined;
    }
    const [a, b] = sockets;
    assert.equal((await request(a, 'live-start')).success, true);
    assert.equal((await request(b, 'stream-select', { videoId: 'netflix:80057281', title: 'x' })).success, false);
    assert.equal((await request(a, 'stream-select', { videoId: 'https://netflix.com', title: 'x' })).success, false);

    const changed = next(b, 'live-video-changed');
    assert.equal((await request(a, 'stream-select', { videoId: 'netflix:80057281', title: 'Série' })).success, true);
    const video = await changed;
    assert.deepEqual([video.videoId, video.isPlaying], ['netflix:80057281', false]);

    let sync = next(b, 'video-sync');
    a.emit('video-play', { roomId, currentTime: 100 });
    sync = await sync;
    assert.ok(sync.isPlaying && sync.currentTime >= 100 && sync.currentTime < 102, String(sync.currentTime));

    // Quem assiste não consegue pausar nem pular para a sala.
    b.emit('video-pause', { roomId, currentTime: 5 });
    b.emit('video-time-update', { roomId, currentTime: 5 });
    const state = await request(b, 'video-sync-request');
    assert.ok(state.isPlaying && state.currentTime >= 100);

    // O nome descoberto depois não reinicia o vídeo.
    assert.equal((await request(a, 'stream-select', { videoId: 'netflix:80057281', title: 'Série · E1' })).success, true);
    assert.ok((await request(b, 'video-sync-request')).currentTime >= 100);
    const items = await prisma.playlistItem.findMany({ where: { live: { roomId } } });
    assert.deepEqual(items.map(item => item.title), ['Série · E1']);

    // Pelo link colado na playlist também começa parado, esperando o player do apresentador.
    assert.equal((await request(a, 'playlist-add', { videoId: 'crunchyroll:GRDV0019R', title: 'Crunchyroll' })).success, true);
    const queued = next(b, 'live-video-changed');
    await request(a, 'playlist-next');
    assert.equal((await queued).isPlaying, false);
    assert.equal((await request(a, 'live-end')).success, true);
  } finally {
    sockets.forEach(socket => socket.disconnect());
    if (roomId) await prisma.room.deleteMany({ where: { id: roomId } });
    await prisma.user.deleteMany({ where: { id: { in: users.map(user => user.id) } } });
    await prisma.$disconnect();
  }
});
