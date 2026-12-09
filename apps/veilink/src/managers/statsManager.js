import os from 'node:os';
import { FRAME_MS } from '../constants.js';

export class StatsManager {
  constructor({ sessions, startedAt = Date.now() }) {
    this.sessions = sessions;
    this.startedAt = startedAt;
    this.frameStats = { sent: 0, nulled: 0 };
    this.lastCpu = process.cpuUsage();
    this.lastCpuAt = process.hrtime.bigint();
    this.lastFrameAt = Date.now();
  }

  players() {
    const all = this.sessions.all().flatMap((session) => [...session.players.players.values()]);
    return { total: all.length, playing: all.filter((player) => player.isPlaying).length };
  }

  cpu() {
    const usage = process.cpuUsage(this.lastCpu);
    const now = process.hrtime.bigint();
    const elapsedUs = Number(now - this.lastCpuAt) / 1000;
    this.lastCpu = process.cpuUsage();
    this.lastCpuAt = now;
    const cores = os.cpus().length;
    return {
      cores,
      systemLoad: Math.min(1, os.loadavg()[0] / cores),
      lavalinkLoad: elapsedUs > 0 ? Math.min(1, (usage.user + usage.system) / elapsedUs / cores) : 0,
    };
  }

  takeFrameStats(playing) {
    const elapsed = Date.now() - this.lastFrameAt;
    const { sent, nulled } = this.frameStats;
    this.frameStats.sent = 0;
    this.frameStats.nulled = 0;
    this.lastFrameAt = Date.now();
    if (playing === 0 || elapsed <= 0) return null;
    const expected = Math.floor(elapsed / FRAME_MS) * playing;
    return {
      sent: Math.round(sent / playing),
      nulled: Math.round(nulled / playing),
      deficit: Math.round(Math.max(0, expected - sent - nulled) / playing),
    };
  }

  build({ includeFrames = false } = {}) {
    const memory = process.memoryUsage();
    const { total, playing } = this.players();
    return {
      players: total,
      playingPlayers: playing,
      uptime: Date.now() - this.startedAt,
      memory: { free: os.freemem(), used: memory.heapUsed, allocated: memory.heapTotal, reservable: memory.rss },
      cpu: this.cpu(),
      frameStats: includeFrames ? this.takeFrameStats(playing) : null,
    };
  }
}
