import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { GatewayOps } from '../constants.js';
import { logger } from '../utils/logger.js';

export const RELAYED_EMITS = new Set(['voice:join-sfu', 'voice:produce', 'voice:state-change', 'voice:leave-sfu']);
export const RELAYED_EVENTS = new Set(['voice:ice-candidate', 'voice:sfu-migrated', 'gateway:disconnect']);

export class RelaySignaling {
  constructor({ session, guildId, socketId, timeoutMs = 8000 }) {
    this.events = new EventEmitter();
    this.session = session;
    this.guildId = guildId;
    this.id = socketId;
    this.timeoutMs = timeoutMs;
    this.pending = new Map();
    this.closed = false;
  }

  send(event, payload, requestId) {
    if (!RELAYED_EMITS.has(event)) throw new Error(`Veilink does not relay ${event}.`);
    logger('debug', 'Relay', `Guild ${this.guildId}: sending ${event}${requestId ? ` (request ${requestId})` : ''}.`);
    this.session.send({ op: GatewayOps.VEILED_SIGNAL, guildId: this.guildId, requestId, event, payload, ack: Boolean(requestId) });
  }

  on(event, listener) {
    this.events.on(event, listener);
    return this;
  }

  off(event, listener) {
    this.events.off(event, listener);
    return this;
  }

  emit(event, payload) {
    if (this.closed) return false;
    this.send(event, payload, null);
    return true;
  }

  emitWithAck(event, payload) {
    if (this.closed) return Promise.reject(new Error('Voice signaling is closed.'));
    const requestId = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        logger('warn', 'Relay', `Guild ${this.guildId}: ${event} got no veiledSignalResult in ${this.timeoutMs} ms. Check that the bot attached the Veilink relay.`);
        reject(new Error(`${event} timed out.`));
      }, this.timeoutMs);
      this.pending.set(requestId, { resolve, reject, timer, event, started: Date.now() });
      try {
        this.send(event, payload, requestId);
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(requestId);
        reject(error);
      }
    });
  }

  handleResult({ requestId, response, error }) {
    const entry = this.pending.get(requestId);
    if (!entry) return false;
    clearTimeout(entry.timer);
    this.pending.delete(requestId);
    const message = error ?? response?.error;
    logger(message ? 'warn' : 'debug', 'Relay', `Guild ${this.guildId}: ${entry.event} ${message ? `failed: ${message}` : 'acknowledged'} after ${Date.now() - entry.started} ms.`);
    if (message) entry.reject(new Error(`${entry.event}: ${message}`));
    else entry.resolve(response ?? {});
    return true;
  }

  handleEvent(event, data) {
    if (!RELAYED_EVENTS.has(event)) {
      logger('debug', 'Relay', `Guild ${this.guildId}: ignored relayed event ${event}.`);
      return false;
    }
    logger('debug', 'Relay', `Guild ${this.guildId}: received ${event}.`);
    this.events.emit(event, data);
    return true;
  }

  close() {
    this.closed = true;
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error('Voice signaling is closed.'));
    }
    this.pending.clear();
    this.events.removeAllListeners();
  }
}
