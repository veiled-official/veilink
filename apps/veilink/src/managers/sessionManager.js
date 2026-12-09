import { generateRandomLetters } from '../utils/ids.js';
import { logger } from '../utils/logger.js';
import { Session } from './session.js';

export class SessionManager {
  constructor({ sources, config, frameStats, playerFactory }) {
    this.sources = sources;
    this.config = config;
    this.frameStats = frameStats;
    this.playerFactory = playerFactory;
    this.active = new Map();
    this.resumable = new Map();
  }

  create(socket, { userId, clientInfo }) {
    const id = generateRandomLetters(16);
    const session = new Session({ id, socket, userId, clientInfo, sources: this.sources, config: this.config, frameStats: this.frameStats, playerFactory: this.playerFactory });
    this.active.set(id, session);
    logger('info', 'Session', `Created session ${id} for ${clientInfo?.name ?? 'unknown client'}.`);
    return session;
  }

  get(id) {
    return this.active.get(id) ?? this.resumable.get(id) ?? null;
  }

  isResumable(id) {
    return this.resumable.has(id);
  }

  async disconnected(id, socket) {
    const session = this.active.get(id);
    if (!session || session.socket !== socket) return;
    if (!session.resuming) {
      await this.destroy(session);
      return;
    }
    this.active.delete(id);
    session.paused = true;
    this.resumable.set(id, session);
    logger('info', 'Session', `Session ${id} paused for ${session.timeout}s.`);
    session.timeoutHandle = setTimeout(() => {
      if (this.resumable.get(id) !== session) return;
      logger('info', 'Session', `Session ${id} resume timeout expired.`);
      void this.destroy(session);
    }, session.timeout * 1000);
    session.timeoutHandle.unref?.();
  }

  resume(id, socket) {
    const session = this.resumable.get(id);
    if (!session) return null;
    this.resumable.delete(id);
    session.attach(socket);
    this.active.set(id, session);
    logger('info', 'Session', `Resuming session ${id}. Replaying ${session.eventQueue.length} queued events to ${session.players.players.size} players.`);
    return session;
  }

  async destroy(session) {
    logger('info', 'Session', `Shutting down session ${session.id} with ${session.players.players.size} players.`);
    clearTimeout(session.timeoutHandle);
    this.active.delete(session.id);
    this.resumable.delete(session.id);
    await session.players.destroyAll();
    try {
      session.socket?.close?.(1000, 'Session destroyed');
    } catch {}
  }

  all() {
    return [...this.active.values(), ...this.resumable.values()];
  }

  async destroyAll() {
    await Promise.all(this.all().map((session) => this.destroy(session)));
  }
}
