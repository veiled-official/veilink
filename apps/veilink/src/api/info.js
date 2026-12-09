import { VERSION } from '../constants.js';
import { sendResponse } from '../utils/http.js';

export default {
  methods: ['GET'],
  handler: ({ context, res }) => sendResponse(res, {
    version: VERSION,
    buildTime: context.startedAt,
    git: { branch: 'unknown', commit: 'unknown', commitTime: 0 },
    node: process.version,
    isVeilink: true,
    voiceTransport: 'veiled',
    voiceSignaling: ['relay'],
    sourceManagers: context.sources.names,
    filters: context.enabledFilters,
    plugins: [],
  }),
};
