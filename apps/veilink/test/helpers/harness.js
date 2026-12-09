import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import { defaultConfig } from '../../src/bootstrap/config.js';
import { VeilinkServer } from '../../src/index.js';
import { Player } from '../../src/playback/player.js';
import { setLogLevel } from '../../src/utils/logger.js';
import { buildTrack } from '../../src/utils/trackCodec.js';

setLogLevel('silent');

export const PASSWORD = 'test-password';
export const TRACK_INFO = { identifier: 'abc123', isSeekable: true, author: 'Author', length: 180000, isStream: false, position: 0, title: 'Test Song', uri: 'https://example.test/song', artworkUrl: null, isrc: null, sourceName: 'youtube' };
export const VOICE = { token: 'app123.secretvalue', laneId: 'lane-1', apiBase: 'https://veiled.test/api/v1', gatewayUrl: 'wss://gateway.veiled.test', sessionId: 'gateway-socket-1' };

export class FakeSources {
  constructor() {
    this.names = ['youtube'];
    this.sources = [{ name: 'youtube' }];
  }

  async loadTracks(identifier) {
    if (identifier === 'none') return { loadType: 'empty', data: {} };
    return { loadType: 'track', data: buildTrack({ ...TRACK_INFO, title: identifier }) };
  }

  async getStreamInput() {
    return { input: 'fake', headers: {}, isFile: true, seekable: true };
  }
}

export class FakeConnection extends EventEmitter {
  constructor() {
    super();
    this.state = 'idle';
    this.packets = [];
  }

  get connected() {
    return this.state === 'connected';
  }

  async join() {
    this.state = 'connected';
  }

  sendOpus(packet) {
    if (!this.connected) return false;
    this.packets.push(packet);
    return true;
  }

  async leave() {
    this.state = 'closed';
  }
}

export class FakePipeline extends EventEmitter {
  constructor({ startMs }) {
    super();
    this.positionMs = startMs;
    this.stream = { ready: false };
    this.closed = false;
  }

  start() {
    setImmediate(() => {
      this.stream.ready = true;
      this.emit('ready');
    });
    return this;
  }

  nextPacket() {
    this.positionMs += 20;
    return Buffer.from([0xf8, 0xff, 0xfe]);
  }

  close() {
    this.closed = true;
  }
}

export async function startServer({ configOverrides = {}, sources = new FakeSources() } = {}) {
  const config = defaultConfig({ server: { host: '127.0.0.1', port: 0, password: PASSWORD }, playback: { playerUpdateInterval: 0, statsUpdateInterval: 0 }, ...configOverrides });
  const connections = [];
  const pipelines = [];
  const playerFactory = (options) => new Player({
    ...options,
    createConnection: () => {
      const connection = new FakeConnection();
      connections.push(connection);
      return connection;
    },
    createPipeline: (pipelineOptions) => {
      const pipeline = new FakePipeline(pipelineOptions);
      pipelines.push(pipeline);
      return pipeline;
    },
    createPacer: () => ({ start() {}, stop() {}, pause() {}, resume() {} }),
  });
  const server = await new VeilinkServer(config, { sources, playerFactory }).start();
  const base = `http://127.0.0.1:${server.port}`;
  return { server, base, connections, pipelines, close: () => server.stop() };
}

export function request(base, path, { method = 'GET', body, auth = PASSWORD } = {}) {
  const headers = {};
  if (auth) headers.Authorization = auth;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

export function connectWs(server, { sessionId, userId = 'bot-user-1', auth = PASSWORD, clientName = 'TestBot/1.0' } = {}) {
  const headers = { 'User-Id': userId, 'Client-Name': clientName };
  if (auth) headers.Authorization = auth;
  if (sessionId) headers['Session-Id'] = sessionId;
  const ws = new WebSocket(`ws://127.0.0.1:${server.port}/v4/websocket`, { headers });
  const messages = [];
  const waiters = [];
  ws.on('message', (data) => {
    const message = JSON.parse(String(data));
    messages.push(message);
    for (const waiter of [...waiters]) {
      if (waiter.predicate(message)) {
        waiters.splice(waiters.indexOf(waiter), 1);
        waiter.resolve(message);
      }
    }
  });
  const waitFor = (predicate, timeoutMs = 3000) => {
    const found = messages.find(predicate);
    if (found) return Promise.resolve(found);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for a WebSocket message.')), timeoutMs);
      waiters.push({ predicate, resolve: (message) => { clearTimeout(timer); resolve(message); } });
    });
  };
  const opened = new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('unexpected-response', (_req, res) => reject(Object.assign(new Error(`HTTP ${res.statusCode}`), { status: res.statusCode })));
    ws.once('error', reject);
  });
  const close = () => new Promise((resolve) => {
    if (ws.readyState === WebSocket.CLOSED) return resolve();
    ws.once('close', resolve);
    ws.close();
  });
  return { ws, messages, waitFor, opened, close };
}

export async function openSession(server) {
  const client = connectWs(server);
  await client.opened;
  const ready = await client.waitFor((message) => message.op === 'ready');
  return { ...client, sessionId: ready.sessionId };
}
