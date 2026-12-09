import { GatewayOps } from '../constants.js';
import { logger } from '../utils/logger.js';
import { PlayerManager } from './playerManager.js';

const MAX_QUEUED_EVENTS = 2000;

export class Session {
  constructor({ id, socket, userId, clientInfo, sources, config, frameStats, playerFactory }) {
    this.id = id;
    this.socket = socket;
    this.userId = userId;
    this.clientInfo = clientInfo;
    this.resuming = false;
    this.timeout = config.session.defaultResumeTimeoutSeconds;
    this.paused = false;
    this.eventQueue = [];
    this.timeoutHandle = null;
    this.players = new PlayerManager({ session: this, sources, config, frameStats, playerFactory });
  }

  send(payload) {
    const data = typeof payload === 'string' ? payload : JSON.stringify(payload);
    if (!this.paused && this.socket?.readyState === 1) {
      this.socket.send(data);
      return true;
    }
    if (this.paused && this.resuming) {
      this.eventQueue.push(data);
      if (this.eventQueue.length > MAX_QUEUED_EVENTS) this.eventQueue.shift();
    }
    return false;
  }

  attach(socket) {
    this.socket = socket;
    this.paused = false;
    clearTimeout(this.timeoutHandle);
    this.timeoutHandle = null;
  }

  flushQueue() {
    const queued = this.eventQueue.splice(0);
    for (const data of queued) this.socket?.send(data);
  }

  signalingTargets(guildId) {
    if (guildId) {
      const signaling = this.players.get(guildId)?.voice.signaling;
      return signaling ? [signaling] : [];
    }
    return [...this.players.players.values()].map((player) => player.voice.signaling).filter(Boolean);
  }

  handleMessage(raw) {
    let message;
    try {
      message = JSON.parse(String(raw));
    } catch {
      logger('warn', 'Session', `Session ${this.id} sent a message that is not JSON.`);
      return false;
    }
    logger('debug', 'Session', () => `Session ${this.id} sent op ${message?.op}${message?.event ? ` (${message.event})` : ''}${message?.guildId ? ` for guild ${message.guildId}` : ''}.`);
    if (message?.op === GatewayOps.VEILED_SIGNAL_RESULT) {
      return this.signalingTargets(message.guildId).some((signaling) => signaling.handleResult(message));
    }
    if (message?.op === GatewayOps.VEILED_SIGNAL_EVENT && typeof message.event === 'string') {
      const targets = this.signalingTargets(message.guildId);
      for (const signaling of targets) signaling.handleEvent(message.event, message.data);
      return targets.length > 0;
    }
    return false;
  }
}
