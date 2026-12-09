import { logger } from '../utils/logger.js';

export function setupGracefulShutdown(server, { exit = (code) => process.exit(code) } = {}) {
  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger('info', 'Server', `${signal} received. Closing sessions and players.`);
    try {
      await server.stop();
      exit(0);
    } catch (error) {
      logger('error', 'Server', `Shutdown failed: ${error.message}`);
      exit(1);
    }
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  return shutdown;
}
