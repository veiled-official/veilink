import { VERSION } from '../constants.js';
import { sendResponse } from '../utils/http.js';

export default {
  methods: ['GET'],
  handler: ({ res }) => sendResponse(res, VERSION.semver),
};
