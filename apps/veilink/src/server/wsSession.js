import { GatewayOps } from '../constants.js';
import { logger } from '../utils/logger.js';

function attach(context, ws, session) {
  ws.on('message', (data) => session.handleMessage(data));
  ws.on('close', (code, reason) => {
    logger('info', 'Session', `Socket for session ${session.id} closed with code ${code}${reason?.length ? ` (${reason})` : ''}.`);
    void context.sessions.disconnected(session.id, ws);
  });
  ws.on('error', (error) => logger('warn', 'Session', `Socket error on ${session.id}: ${error.message}`));
}

export function handleClientWebSocket(context, ws, { clientInfo, userId, sessionId }) {
  if (sessionId) {
    const session = context.sessions.resume(sessionId, ws);
    if (session && session.userId === userId) {
      attach(context, ws, session);
      ws.send(JSON.stringify({ op: GatewayOps.READY, resumed: true, sessionId }));
      session.flushQueue();
      session.players.forceUpdates();
      return session;
    }
    if (session) {
      logger('warn', 'Session', `Session ${sessionId} belongs to another user. Veilink destroyed it and opened a new session.`);
      void context.sessions.destroy(session);
    }
  }
  const session = context.sessions.create(ws, { userId, clientInfo });
  attach(context, ws, session);
  ws.send(JSON.stringify({ op: GatewayOps.READY, resumed: false, sessionId: session.id }));
  ws.send(JSON.stringify({ op: GatewayOps.STATS, ...context.stats.build() }));
  return session;
}
