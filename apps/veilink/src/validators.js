import { validateFilters } from './playback/processing/filtersManager.js';
import { validateVoicePayload } from './playback/playerVoice.js';

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isTime = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;

export function validatePlayerPatch(body, { enabledFilters } = {}) {
  if (!isObject(body)) return { error: 'Body must be a JSON object.' };
  const patch = {};
  const track = body.track;
  if (track !== undefined) {
    if (!isObject(track)) return { error: 'track must be an object.' };
    if (track.encoded !== undefined && track.encoded !== null && typeof track.encoded !== 'string') return { error: 'track.encoded must be a string or null.' };
    if (track.identifier !== undefined && typeof track.identifier !== 'string') return { error: 'track.identifier must be a string.' };
    if (track.encoded !== undefined && track.identifier !== undefined) return { error: 'Send track.encoded or track.identifier, not both.' };
    if (track.userData !== undefined && !isObject(track.userData)) return { error: 'track.userData must be an object.' };
    patch.track = track;
  } else if (body.encodedTrack !== undefined || body.identifier !== undefined) {
    if (body.encodedTrack !== undefined && body.encodedTrack !== null && typeof body.encodedTrack !== 'string') return { error: 'encodedTrack must be a string or null.' };
    if (body.identifier !== undefined && typeof body.identifier !== 'string') return { error: 'identifier must be a string.' };
    patch.track = body.encodedTrack !== undefined ? { encoded: body.encodedTrack } : { identifier: body.identifier };
  }
  if (body.position !== undefined) {
    if (!isTime(body.position)) return { error: 'position must be a non-negative number.' };
    patch.position = body.position;
  }
  if (body.endTime !== undefined) {
    if (body.endTime !== null && !isTime(body.endTime)) return { error: 'endTime must be a non-negative number or null.' };
    patch.endTime = body.endTime;
  }
  if (body.volume !== undefined) {
    if (!Number.isInteger(body.volume) || body.volume < 0 || body.volume > 1000) return { error: 'volume must be an integer between 0 and 1000.' };
    patch.volume = body.volume;
  }
  if (body.paused !== undefined) {
    if (typeof body.paused !== 'boolean') return { error: 'paused must be a boolean.' };
    patch.paused = body.paused;
  }
  if (body.filters !== undefined) {
    const result = validateFilters(body.filters, enabledFilters);
    if (result.error) return result;
    patch.filters = result.filters;
  }
  if (body.voice !== undefined) {
    const result = validateVoicePayload(body.voice);
    if (result.error) return result;
    patch.voice = result.voice;
  }
  return { patch };
}

export function validateSessionPatch(body) {
  if (!isObject(body)) return { error: 'Body must be a JSON object.' };
  if (body.resuming !== undefined && typeof body.resuming !== 'boolean') return { error: 'resuming must be a boolean.' };
  if (body.timeout !== undefined && (!Number.isInteger(body.timeout) || body.timeout < 0 || body.timeout > 86400)) return { error: 'timeout must be an integer number of seconds between 0 and 86400.' };
  return { patch: body };
}
