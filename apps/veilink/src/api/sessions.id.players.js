import { applyPlayerPatch } from '../playback/applyPlayerPatch.js';
import { sendErrorResponse, sendResponse } from '../utils/http.js';
import { validatePlayerPatch } from '../validators.js';

export default {
  methods: ['GET', 'PATCH', 'DELETE'],
  handler: async ({ context, req, res, url, params }) => {
    const [sessionId, guildId] = params;
    const session = context.sessions.get(sessionId);
    if (!session) return sendErrorResponse(res, 404, 'Not Found', "The provided sessionId doesn't exist.", url.pathname);
    if (!guildId) {
      if (req.method !== 'GET') return sendErrorResponse(res, 405, 'Method Not Allowed', 'Method Not Allowed', url.pathname);
      return sendResponse(res, session.players.toJSON());
    }
    if (req.method === 'GET') {
      const player = session.players.get(guildId);
      if (!player) return sendErrorResponse(res, 404, 'Not Found', 'Player not found.', url.pathname);
      return sendResponse(res, player.toJSON());
    }
    if (req.method === 'DELETE') {
      await session.players.destroy(guildId);
      return sendResponse(res, null, 204);
    }
    const noReplaceRaw = url.searchParams.get('noReplace');
    if (noReplaceRaw !== null && !['true', 'false'].includes(noReplaceRaw.toLowerCase())) {
      return sendErrorResponse(res, 400, 'Bad Request', 'noReplace must be true or false.', url.pathname);
    }
    const { patch, error } = validatePlayerPatch(req.body, { enabledFilters: context.config.filters.enabled });
    if (error) return sendErrorResponse(res, 400, 'Bad Request', error, url.pathname);
    try {
      const json = await applyPlayerPatch({ players: session.players, sources: context.sources, guildId, patch, noReplace: noReplaceRaw?.toLowerCase() === 'true' });
      sendResponse(res, json);
    } catch (failure) {
      if (failure.status) return sendErrorResponse(res, failure.status, 'Bad Request', failure.message, url.pathname);
      throw failure;
    }
  },
};
