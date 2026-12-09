import { sendErrorResponse, sendResponse } from '../utils/http.js';
import { buildTrack } from '../utils/trackCodec.js';

export default {
  methods: ['POST'],
  handler: ({ req, res, url }) => {
    if (!Array.isArray(req.body) || req.body.some((info) => !info?.title || !info?.identifier || !info?.sourceName)) {
      return sendErrorResponse(res, 400, 'Bad Request', 'Body must be an array of track info objects with title, identifier and sourceName.', url.pathname);
    }
    sendResponse(res, req.body.map((info) => buildTrack(info).encoded));
  },
};
