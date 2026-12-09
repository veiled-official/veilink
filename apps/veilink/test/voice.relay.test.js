import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { attachVeilinkRelay, veiledVoicePayload } from '../client/veilinkRelay.js';
import { defaultConfig } from '../src/bootstrap/config.js';
import { Session } from '../src/managers/session.js';
import { RelaySignaling } from '../src/voice/relaySignaling.js';
import { VeiledVoiceConnection } from '../src/voice/veiledVoiceConnection.js';
import './helpers/quiet.js';

class FakeEvent {
  subscribe() {
    return { unsubscribe() {} };
  }
}

function fakePeer(log) {
  return {
    iceGatheringState: 'complete',
    iceConnectionState: 'connected',
    iceGatheringStateChange: new FakeEvent(),
    iceConnectionStateChange: new FakeEvent(),
    addTransceiver: () => ({ mid: '0', sender: { registerTrack() {} } }),
    createOffer: async () => ({ type: 'offer', sdp: 'offer-sdp' }),
    setLocalDescription: async function (description) { this.localDescription = description; },
    setRemoteDescription: async (description) => log.push(`remote:${description.type}`),
    addIceCandidate: async (candidate) => log.push(`ice:${candidate}`),
    close: async () => log.push('pc:close'),
  };
}

function fakeGateway(log, { midFailures = 1 } = {}) {
  const socket = new EventEmitter();
  socket.id = 'gateway-socket-42';
  const originalEmit = socket.emit.bind(socket);
  let failures = midFailures;
  socket.emit = (event, payload, ack) => {
    if (typeof ack !== 'function' && !event.startsWith('voice:')) return originalEmit(event, payload);
    log.push(`gateway:${event}`);
    if (event === 'voice:join-sfu') ack({ answerSdp: 'answer-sdp', sessionId: 'db-session' });
    else if (event === 'voice:produce') ack(failures-- > 0 ? { error: 'MID is not available for publishing' } : { producerId: 'p1' });
    else if (ack) ack({});
    return true;
  };
  return { socket, deliver: (event, data) => originalEmit(event, data) };
}

function fakeFetch(log) {
  return async (url, options = {}) => {
    const path = new URL(url).pathname.replace('/api/v1', '');
    log.push(`rest:${options.method ?? 'GET'} ${path}`);
    if (path === '/voice/join') log.push(`join-session:${JSON.parse(options.body).sessionId}`);
    if (path === '/voice/ice-servers') return { ok: true, json: async () => ({ iceServers: [{ urls: 'stun:stun.veiled.test:3478' }] }) };
    return { ok: true, json: async () => ({ success: true }) };
  };
}

function wire({ midFailures } = {}) {
  const log = [];
  const config = defaultConfig();
  const veilinkSide = new EventEmitter();
  const botSide = new EventEmitter();
  veilinkSide.readyState = 1;
  botSide.readyState = 1;
  veilinkSide.send = (data) => setImmediate(() => botSide.emit('message', data));
  botSide.send = (data) => setImmediate(() => veilinkSide.emit('message', data));
  const session = new Session({ id: 's1', socket: veilinkSide, userId: 'bot-user', clientInfo: { name: 'test' }, sources: {}, config, frameStats: { sent: 0, nulled: 0 } });
  veilinkSide.on('message', (data) => session.handleMessage(data));
  const gateway = fakeGateway(log, { midFailures });
  const detach = attachVeilinkRelay({ veilinkSocket: botSide, gatewaySocket: gateway.socket });
  const voice = veiledVoicePayload({ token: 'Bot app.secret', laneId: 'lane-9', apiBase: 'https://veiled.test/api/v1', gatewayUrl: 'wss://gw.veiled.test', gatewaySocket: gateway.socket });
  const signaling = new RelaySignaling({ session, guildId: 'room-9', socketId: voice.sessionId, timeoutMs: 1000 });
  const player = { voice: { signaling } };
  session.players.players.set('room-9', player);
  const track = { id: 'track-1', written: [], writeRtp(packet) { this.written.push(packet); } };
  const connection = new VeiledVoiceConnection({
    api: voice.apiBase,
    token: voice.token,
    botUserId: 'bot-user',
    lane: { id: voice.laneId, type: 'ROOM' },
    signaling,
    options: { produceRetryDelayMs: 1 },
    dependencies: { fetch: fakeFetch(log), createPeerConnection: () => fakePeer(log), createMediaStreamTrack: () => track, sleep: async () => {} },
  });
  return { log, connection, gateway, detach, track, signaling, botSide, voice };
}

test('voice join runs over the bot gateway relay in the Veiled order', async () => {
  const { log, connection, voice } = wire();
  assert.equal(voice.token, 'app.secret');
  await connection.join();
  assert.equal(connection.connected, true);
  assert.deepEqual(log, [
    'rest:POST /voice/join',
    'join-session:gateway-socket-42',
    'rest:GET /voice/ice-servers',
    'gateway:voice:join-sfu',
    'remote:answer',
    'gateway:voice:state-change',
    'gateway:voice:produce',
    'gateway:voice:produce',
  ]);
});

test('Opus packets are written as RTP after the join', async () => {
  const { connection, track } = wire({ midFailures: 0 });
  assert.equal(connection.sendOpus(Buffer.from([1, 2, 3])), false);
  await connection.join();
  assert.equal(connection.sendOpus(Buffer.from([1, 2, 3])), true);
  assert.equal(connection.sendOpus(Buffer.from([4])), true);
  assert.equal(track.written.length, 2);
  assert.equal(track.written[1].header.sequenceNumber, (track.written[0].header.sequenceNumber + 1) & 0xffff);
  assert.equal(track.written[1].header.timestamp, (track.written[0].header.timestamp + 960) >>> 0);
});

test('relayed ICE candidates reach the peer connection', async () => {
  const { connection, gateway, log } = wire({ midFailures: 0 });
  await connection.join();
  gateway.deliver('voice:ice-candidate', { callId: 'lane-9', candidate: 'cand-1' });
  gateway.deliver('voice:ice-candidate', { callId: 'other-lane', candidate: 'cand-2' });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(log.includes('ice:cand-1'));
  assert.ok(!log.includes('ice:cand-2'));
});

test('a bot gateway disconnect closes the voice connection', async () => {
  const { connection, gateway, log } = wire({ midFailures: 0 });
  await connection.join();
  const failed = new Promise((resolve) => connection.once('failed', resolve));
  gateway.deliver('disconnect', 'transport close');
  const error = await failed;
  assert.match(error.message, /gateway disconnected/);
  await new Promise((resolve) => connection.once('closed', resolve));
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(log.includes('gateway:voice:leave-sfu'));
  assert.ok(log.includes('rest:POST /voice/leave'));
  assert.ok(log.includes('pc:close'));
});

test('the bot relay refuses events outside the voice allow-list', async () => {
  const { botSide, gateway, log } = wire();
  const replies = [];
  botSide.send = (data) => replies.push(JSON.parse(data));
  botSide.emit('message', JSON.stringify({ op: 'veiledSignal', guildId: 'g', requestId: 'r1', event: 'MESSAGE_CREATE', payload: {}, ack: true }));
  assert.equal(replies[0].error, 'The bot does not relay MESSAGE_CREATE.');
  assert.ok(!log.some((line) => line.includes('MESSAGE_CREATE')));
  assert.equal(gateway.socket.listenerCount('voice:ice-candidate'), 1);
});

test('Veilink cannot ask the relay for a non-voice event', async () => {
  const { signaling } = wire();
  await assert.rejects(signaling.emitWithAck('MESSAGE_CREATE', {}), /does not relay/);
});

test('signaling times out when the bot does not answer', async () => {
  const session = { send() {} };
  const signaling = new RelaySignaling({ session, guildId: 'g', socketId: 's', timeoutMs: 30 });
  await assert.rejects(signaling.emitWithAck('voice:join-sfu', {}), /timed out/);
});

test('Veilink source never opens its own Socket.IO connection', async () => {
  const root = new URL('../src/', import.meta.url).pathname;
  const files = [];
  const walk = async (dir) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) await walk(join(dir, entry.name));
      else if (entry.name.endsWith('.js')) files.push(join(dir, entry.name));
    }
  };
  await walk(root);
  for (const file of files) assert.doesNotMatch(await readFile(file, 'utf8'), /socket\.io-client/, file);
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.dependencies['socket.io-client'], undefined);
});

test('leave during the ICE server request stops the join before a peer exists', async () => {
  let release;
  const created = [];
  const connection = new VeiledVoiceConnection({
    api: 'https://veiled.test/api/v1',
    token: 'app.secret',
    botUserId: 'bot',
    lane: { id: 'lane', type: 'ROOM' },
    signaling: { id: 'sock', on() {}, off() {}, emit() {}, emitWithAck: async () => ({}) },
    dependencies: {
      fetch: async () => ({ ok: true, json: async () => ({}) }),
      fetchIceServers: () => new Promise((resolve) => { release = resolve; }),
      createPeerConnection: () => { created.push(1); return fakePeer([]); },
    },
  });
  const joining = connection.join();
  await new Promise((resolve) => setTimeout(resolve, 10));
  await connection.leave();
  release([{ urls: ['stun:x'] }]);
  await assert.rejects(joining, /closed while joining/);
  assert.equal(created.length, 0);
});

class ListeningEvent {
  constructor() { this.listeners = new Set(); }
  subscribe(listener) {
    this.listeners.add(listener);
    return { unsubscribe: () => this.listeners.delete(listener) };
  }
  execute(value) { for (const listener of this.listeners) listener(value); }
}

function watchedPeer(log) {
  const peer = fakePeer(log);
  peer.iceConnectionStateChange = new ListeningEvent();
  return peer;
}

test('a failed media connection reconnects audio on a new peer without leaving the lane', async () => {
  const { connection, log, track } = wire({ midFailures: 0 });
  const peers = [];
  connection.createPeerConnection = () => { const peer = watchedPeer(log); peers.push(peer); return peer; };
  await connection.join();
  log.length = 0;
  const reconnected = new Promise((resolve) => connection.once('reconnected', resolve));
  peers[0].iceConnectionStateChange.execute('failed');
  assert.equal(connection.sendOpus(Buffer.from([1])), false);
  await reconnected;
  assert.equal(connection.connected, true);
  assert.equal(connection.pc, peers[1]);
  assert.deepEqual(log, ['pc:close', 'rest:GET /voice/ice-servers', 'gateway:voice:join-sfu', 'remote:answer', 'gateway:voice:state-change', 'gateway:voice:produce']);
  assert.equal(connection.sendOpus(Buffer.from([2])), true);
  assert.equal(track.written.length, 1);
});

test('an SFU move reconnects audio instead of closing the connection', async () => {
  const { connection, gateway, log } = wire({ midFailures: 0 });
  connection.createPeerConnection = () => watchedPeer(log);
  await connection.join();
  const reconnected = new Promise((resolve) => connection.once('reconnected', resolve));
  gateway.deliver('voice:sfu-migrated', { callId: 'lane-9' });
  await reconnected;
  assert.equal(connection.connected, true);
  assert.ok(!log.includes('rest:POST /voice/leave'));
});

test('audio reconnect gives up and fails after the last attempt', async () => {
  const { connection, log } = wire({ midFailures: 0 });
  const peers = [];
  connection.createPeerConnection = () => { const peer = watchedPeer(log); peers.push(peer); return peer; };
  connection.options.reconnectAttempts = 2;
  await connection.join();
  connection.signaling.emitWithAck = async () => { throw new Error('SFU unavailable'); };
  const failed = new Promise((resolve) => connection.once('failed', resolve));
  peers[0].iceConnectionStateChange.execute('failed');
  assert.match((await failed).message, /Could not reconnect audio/);
  await new Promise((resolve) => connection.once('closed', resolve));
  assert.ok(log.includes('rest:POST /voice/leave'));
});
