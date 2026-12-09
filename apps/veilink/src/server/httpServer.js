import http from 'node:http';
import { createApiHandler } from '../api/index.js';
import { createWsRouter } from './wsRouter.js';
import { handleClientWebSocket } from './wsSession.js';

export function createHttpServer(context, routes) {
  const handleApi = createApiHandler(context, routes);
  const server = http.createServer((req, res) => void handleApi(req, res));
  const wsRouter = createWsRouter({ context, onConnection: (ws, info) => handleClientWebSocket(context, ws, info) });
  server.on('upgrade', (request, socket, head) => wsRouter.handleUpgrade(request, socket, head));
  return { server, wsRouter };
}
