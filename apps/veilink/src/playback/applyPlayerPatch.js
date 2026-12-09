import { decodeTrack } from '../utils/trackCodec.js';

export class PatchError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function resolveTrack(sources, track) {
  if (track.encoded === null) return null;
  if (typeof track.encoded === 'string') {
    try {
      return { encoded: track.encoded, info: decodeTrack(track.encoded), pluginInfo: {}, userData: track.userData ?? {} };
    } catch (error) {
      throw new PatchError(400, `track.encoded is invalid: ${error.message}`);
    }
  }
  if (typeof track.identifier === 'string') {
    const result = await sources.loadTracks(track.identifier);
    if (result.loadType !== 'track') throw new PatchError(400, `track.identifier did not load a single track (loadType ${result.loadType}).`);
    return { ...result.data, userData: track.userData ?? {} };
  }
  return undefined;
}

export async function applyPlayerPatch({ players, sources, guildId, patch, noReplace }) {
  const player = players.create(guildId);
  if (patch.voice) await player.updateVoice(patch.voice);
  if (patch.track) {
    const resolved = await resolveTrack(sources, patch.track);
    if (resolved === null) player.stop();
    else if (resolved) await player.play(resolved, { startTime: patch.position, endTime: patch.endTime ?? undefined, noReplace });
    else if (patch.track.userData && player.track) player.track.userData = patch.track.userData;
  }
  if (patch.volume !== undefined) player.setVolume(patch.volume);
  if (patch.paused !== undefined) player.setPaused(patch.paused);
  const played = patch.track && (patch.track.encoded || patch.track.identifier);
  if (!played && (patch.position !== undefined || patch.endTime !== undefined)) await player.seek(patch.position, patch.endTime);
  if (patch.filters !== undefined) player.setFilters(patch.filters);
  return player.toJSON();
}
