import { sendErrorResponse, sendJson } from '../utils/http.js';
import { buildTrack } from '../utils/trackCodec.js';

export default {
  methods: ['GET'],
  handler: ({ res, url }) => {
    try {
      const info = JSON.parse(url.searchParams.get('track') ?? '');
      if (!info?.title || !info?.identifier || !info?.sourceName) throw new Error('track needs title, identifier and sourceName.');
      sendJson(res, buildTrack(info).encoded);
    } catch (error) {
      sendErrorResponse(res, 400, 'Bad Request', `track query parameter must be track info JSON: ${error.message}`, url.pathname);
    }
  },
};
