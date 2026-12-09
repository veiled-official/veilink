import { WebSocketServer } from 'ws';
import { isAuthorized } from '../api/index.js';
import { PATH_VERSION } from '../constants.js';
import { isValidUserId, parseClient } from '../utils/ids.js';
import { logger } from '../utils/logger.js';

function rejectUpgrade(socket, status, title, reason) {
  const body = JSON.stringify({ timestamp: Date.now(), status, error: title, message: reason, path: `/${PATH_VERSION}/websocket` });
  socket.write(`HTTP/1.1 ${status} ${title}\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`);
  socket.destroy();
}

export function validateUpgrade(request, password) {
  const url = new URL(request.url, 'http://veilink.local');
  if (url.pathname !== `/${PATH_VERSION}/websocket`) return { status: 404, title: 'Not Found', reason: 'Invalid path for WebSocket upgrade.' };
  if (!isAuthorized(request.headers.authorization, password)) return { status: 401, title: 'Unauthorized', reason: 'Invalid password provided.' };
  const clientInfo = parseClient(request.headers['client-name']);
  if (!clientInfo) return { status: 400, title: 'Bad Request', reason: 'Invalid or missing Client-Name header.' };
  const userId = request.headers['user-id'];
  if (!isValidUserId(userId)) return { status: 400, title: 'Bad Request', reason: 'Missing or invalid User-Id header.' };
  return { clientInfo, userId, sessionId: request.headers['session-id'] || null };
}

export function createWsRouter({ context, onConnection }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: context.config.server.maxBodySize });
  return {
    wss,
    handleUpgrade(request, socket, head) {
      const result = validateUpgrade(request, context.config.server.password);
      if (result.status) {
        logger('warn', 'Session', `WebSocket rejected from ${request.socket?.remoteAddress ?? 'unknown'}: ${result.reason}`);
        return rejectUpgrade(socket, result.status, result.title, result.reason);
      }
      const resumable = result.sessionId && context.sessions.isResumable(result.sessionId);
      const client = `${result.clientInfo.name}${result.clientInfo.version ? `/${result.clientInfo.version}` : ''}`;
      logger('info', 'Session', `New connection from ${request.socket?.remoteAddress ?? 'unknown'}. Client ${client}, user ${result.userId}${result.sessionId ? `, resume ${result.sessionId} ${resumable ? 'accepted' : 'not available'}` : ''}.`);
      wss.handleUpgrade(request, socket, head, (ws) => onConnection(ws, { ...result, sessionId: resumable ? result.sessionId : null }));
    },
    close() {
      for (const client of wss.clients) client.terminate();
      wss.close();
    },
  };
}
