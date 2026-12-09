import { sendErrorResponse, sendResponse } from '../utils/http.js';
import { decodeTrack } from '../utils/trackCodec.js';

export default {
  methods: ['POST'],
  handler: ({ req, res, url }) => {
    if (!Array.isArray(req.body) || req.body.some((item) => typeof item !== 'string')) {
      return sendErrorResponse(res, 400, 'Bad Request', 'Body must be an array of encoded track strings.', url.pathname);
    }
    try {
      sendResponse(res, req.body.map((encoded) => ({ encoded, info: decodeTrack(encoded), pluginInfo: {}, userData: {} })));
    } catch (error) {
      sendErrorResponse(res, 400, 'Bad Request', error.message, url.pathname);
    }
  },
};
