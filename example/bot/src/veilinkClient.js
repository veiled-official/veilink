import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import { attachVeilinkRelay } from '../../../apps/veilink/client/veilinkRelay.js';

export class VeilinkClient extends EventEmitter {
  constructor({ url, password, userId, gatewaySocket }) {
    super();
    this.url = url;
    this.password = password;
    this.userId = userId;
    this.gatewaySocket = gatewaySocket;
    this.sessionId = null;
  }

  connect() {
    const headers = { Authorization: this.password, 'User-Id': this.userId, 'Client-Name': 'VeilinkExampleBot/0.1.0' };
    if (this.sessionId) headers['Session-Id'] = this.sessionId;
    this.socket = new WebSocket(`${this.url.replace(/^http/, 'ws')}/v4/websocket`, { headers });
    this.detach?.();
    this.detach = attachVeilinkRelay({ veilinkSocket: this.socket, gatewaySocket: this.gatewaySocket });
    this.socket.on('message', (raw) => this.onMessage(JSON.parse(String(raw))));
    this.socket.on('close', () => {
      this.emit('disconnected');
      setTimeout(() => this.connect(), 3000).unref();
    });
    this.socket.on('error', (error) => this.emit('error', error));
  }

  async onMessage(message) {
    if (message.op === 'ready') {
      this.sessionId = message.sessionId;
      if (!message.resumed) await this.request(`/v4/sessions/${this.sessionId}`, 'PATCH', { resuming: true, timeout: 60 });
      this.emit('ready', message);
    } else if (message.op === 'event') {
      this.emit('event', message);
    }
  }

  async request(path, method = 'GET', body) {
    const headers = { Authorization: this.password };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(`${this.url}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    if (response.status === 204) return null;
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.message || `Veilink HTTP ${response.status}`);
    return data;
  }

  loadTracks(identifier) {
    return this.request(`/v4/loadtracks?identifier=${encodeURIComponent(identifier)}`);
  }

  updatePlayer(guildId, body) {
    if (!this.sessionId) throw new Error('Veilink is not connected yet.');
    return this.request(`/v4/sessions/${this.sessionId}/players/${guildId}`, 'PATCH', body);
  }

  destroyPlayer(guildId) {
    return this.request(`/v4/sessions/${this.sessionId}/players/${guildId}`, 'DELETE');
  }
}
