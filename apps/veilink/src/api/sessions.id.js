import { sendErrorResponse, sendResponse } from '../utils/http.js';
import { logger } from '../utils/logger.js';
import { validateSessionPatch } from '../validators.js';

export default {
  methods: ['PATCH'],
  handler: ({ context, req, res, url, params }) => {
    const session = context.sessions.get(params[0]);
    if (!session) return sendErrorResponse(res, 404, 'Not Found', "The provided sessionId doesn't exist.", url.pathname);
    const { patch, error } = validateSessionPatch(req.body);
    if (error) return sendErrorResponse(res, 400, 'Bad Request', error, url.pathname);
    if (patch.resuming !== undefined) session.resuming = patch.resuming;
    if (patch.timeout !== undefined) session.timeout = patch.timeout;
    logger('debug', 'Session', `Session ${session.id} updated. Resuming: ${session.resuming}, timeout: ${session.timeout}s.`);
    sendResponse(res, { resuming: session.resuming, timeout: session.timeout });
  },
};
