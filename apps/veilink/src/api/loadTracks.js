import { sendErrorResponse, sendResponse } from '../utils/http.js';

export default {
  methods: ['GET'],
  handler: async ({ context, res, url }) => {
    const identifier = url.searchParams.get('identifier');
    if (!identifier) return sendErrorResponse(res, 400, 'Bad Request', 'identifier query parameter is required.', url.pathname);
    sendResponse(res, await context.sources.loadTracks(identifier));
  },
};
