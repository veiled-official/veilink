import { Player } from '../playback/player.js';
import { logger } from '../utils/logger.js';

export class PlayerManager {
  constructor({ session, sources, config, frameStats, playerFactory }) {
    this.session = session;
    this.sources = sources;
    this.config = config;
    this.frameStats = frameStats;
    this.playerFactory = playerFactory ?? ((options) => new Player(options));
    this.players = new Map();
    this.timer = null;
  }

  get(guildId) {
    return this.players.get(guildId) ?? null;
  }

  create(guildId) {
    let player = this.players.get(guildId);
    if (player) return player;
    player = this.playerFactory({ guildId, session: this.session, sources: this.sources, config: this.config, frameStats: this.frameStats });
    this.players.set(guildId, player);
    logger('debug', 'Player', `Created player for guild ${guildId} in session ${this.session.id}.`);
    this.ensureTimer();
    return player;
  }

  ensureTimer() {
    if (this.timer || this.config.playback.playerUpdateInterval <= 0) return;
    this.timer = setInterval(() => {
      for (const player of this.players.values()) if (player.track) player.sendUpdate();
    }, this.config.playback.playerUpdateInterval);
    this.timer.unref?.();
  }

  async destroy(guildId) {
    const player = this.players.get(guildId);
    if (!player) return false;
    this.players.delete(guildId);
    logger('debug', 'Player', `Destroying player for guild ${guildId} in session ${this.session.id}.`);
    await player.destroy();
    if (this.players.size === 0) this.clearTimer();
    return true;
  }

  async destroyAll() {
    await Promise.all([...this.players.keys()].map((guildId) => this.destroy(guildId)));
    this.clearTimer();
  }

  clearTimer() {
    clearInterval(this.timer);
    this.timer = null;
  }

  forceUpdates() {
    for (const player of this.players.values()) player.sendUpdate();
  }

  toJSON() {
    return [...this.players.values()].map((player) => player.toJSON());
  }
}
