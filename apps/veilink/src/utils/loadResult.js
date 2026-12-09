import { Severity } from '../constants.js';
import { buildTrack } from './trackCodec.js';

export const trackResult = (info) => ({ loadType: 'track', data: buildTrack(info) });
export const searchResult = (infos) => (infos.length ? { loadType: 'search', data: infos.map((info) => buildTrack(info)) } : emptyResult());
export const playlistResult = (name, infos, selectedTrack = -1) => ({
  loadType: 'playlist',
  data: { info: { name, selectedTrack }, pluginInfo: {}, tracks: infos.map((info) => buildTrack(info)) },
});
export const emptyResult = () => ({ loadType: 'empty', data: {} });
export const errorResult = (message, severity = Severity.COMMON, cause = message) => ({ loadType: 'error', data: { message, severity, cause } });
