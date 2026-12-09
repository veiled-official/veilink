import { sendErrorResponse, sendResponse } from '../utils/http.js';
import { decodeTrack } from '../utils/trackCodec.js';

export default {
  methods: ['GET'],
  handler: ({ res, url }) => {
    const encoded = url.searchParams.get('encodedTrack') ?? url.searchParams.get('track');
    if (!encoded) return sendErrorResponse(res, 400, 'Bad Request', 'encodedTrack query parameter is required.', url.pathname);
    try {
      sendResponse(res, { encoded, info: decodeTrack(encoded), pluginInfo: {}, userData: {} });
    } catch (error) {
      sendErrorResponse(res, 400, 'Bad Request', error.message, url.pathname);
    }
  },
};
