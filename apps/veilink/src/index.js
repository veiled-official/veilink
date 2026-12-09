import { fileURLToPath } from 'node:url';
import { loadRoutes } from './api/index.js';
import { loadConfig } from './bootstrap/config.js';
import { setupGracefulShutdown } from './bootstrap/shutdown.js';
import { GatewayOps } from './constants.js';
import { SessionManager } from './managers/sessionManager.js';
import { SourceManager } from './managers/sourceManager.js';
import { StatsManager } from './managers/statsManager.js';
import { FILTER_CLASSES } from './playback/processing/filtersManager.js';
import { createHttpServer } from './server/httpServer.js';
import { configureLogger, enabledDebugCategories, logger } from './utils/logger.js';

export class VeilinkServer {
  constructor(config, { sources, playerFactory } = {}) {
    this.config = config;
    this.startedAt = Date.now();
    this.sources = sources ?? new SourceManager({ config });
    this.stats = new StatsManager({ sessions: null, startedAt: this.startedAt });
    this.sessions = new SessionManager({ sources: this.sources, config, frameStats: this.stats.frameStats, playerFactory });
    this.stats.sessions = this.sessions;
    this.enabledFilters = Object.keys(FILTER_CLASSES).filter((key) => config.filters.enabled[key] !== false);
  }

  async start() {
    if (!this.sources.sources?.length && this.sources.load) await this.sources.load();
    const routes = await loadRoutes();
    const { server, wsRouter } = createHttpServer(this, routes);
    this.server = server;
    this.wsRouter = wsRouter;
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(this.config.server.port, this.config.server.host, () => {
        server.off('error', reject);
        resolve();
      });
    });
    this.port = server.address().port;
    if (this.config.playback.statsUpdateInterval > 0) {
      this.statsTimer = setInterval(() => this.broadcastStats(), this.config.playback.statsUpdateInterval);
      this.statsTimer.unref();
    }
    logger('info', 'Server', `Veilink listening on ${this.config.server.host}:${this.port}. Sources: ${this.sources.names.join(', ')}.`);
    logger('info', 'Server', `Filters: ${this.enabledFilters.join(', ') || 'none'}. Log level: ${this.config.logging.level}. Debug categories: ${enabledDebugCategories().join(', ') || 'none'}.`);
    if (this.config.server.password === 'youshallnotpass') logger('warn', 'Server', 'The server password is the default value. Set server.password or VEILINK_PASSWORD before you expose Veilink.');
    return this;
  }

  broadcastStats() {
    const payload = { op: GatewayOps.STATS, ...this.stats.build({ includeFrames: true }) };
    for (const session of this.sessions.active.values()) session.send(payload);
    logger('debug', 'Stats', () => `Sent stats to ${this.sessions.active.size} sessions. Players: ${payload.players}, playing: ${payload.playingPlayers}, memory: ${Math.round((payload.memory?.used ?? 0) / 1048576)} MB.`);
  }

  async stop() {
    clearInterval(this.statsTimer);
    await this.sessions.destroyAll();
    this.wsRouter?.close();
    if (this.server?.listening) await new Promise((resolve) => this.server.close(() => resolve()));
    this.server?.closeAllConnections?.();
    logger('info', 'Server', 'Veilink stopped.');
  }
}

async function main() {
  const config = await loadConfig();
  configureLogger(config.logging);
  const server = await new VeilinkServer(config).start();
  setupGracefulShutdown(server);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => {
    logger('error', 'Server', `Veilink failed to start: ${error.message}`);
    process.exit(1);
  });
}
