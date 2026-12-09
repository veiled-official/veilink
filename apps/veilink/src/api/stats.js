import { sendResponse } from '../utils/http.js';

export default {
  methods: ['GET'],
  handler: ({ context, res }) => sendResponse(res, context.stats.build()),
};
