import { veiledVoicePayload } from '../../../apps/veilink/client/veilinkRelay.js';
import { RoomQueue } from './roomQueue.js';

const HELP = 'Commands: !play <link or search>, !skip, !stop, !pause, !resume, !volume <0-200>, !nightcore, !normal, !queue, !leave';

export function createMusic({ api, veilink, gateway, env }) {
  const queue = new RoomQueue();
  const label = (track) => `${track.info.title} (${track.info.author})`;

  async function findVoiceLane(roomId, userId) {
    const lanes = (await api.roomLanes(roomId)).filter((lane) => lane.type === 'VOICE' || lane.type === 'STAGE');
    for (const lane of lanes) {
      const states = await api.voiceStates(lane.id).catch(() => null);
      if (states?.users?.some((user) => user.userId === userId)) return lane;
    }
    return null;
  }

  async function start(roomId, room, track) {
    room.current = track;
    const voice = veiledVoicePayload({ token: env.token, laneId: room.voiceLaneId, apiBase: env.apiBase, gatewayUrl: env.gatewayUrl, gatewaySocket: gateway, laneType: room.laneType });
    await veilink.updatePlayer(roomId, { voice, track: { encoded: track.encoded } });
  }

  veilink.on('event', async (event) => {
    const room = queue.rooms.get(event.guildId);
    if (!room) return;
    if (event.type === 'TrackStartEvent') await api.say(room.textLaneId, `Now playing: ${label(event.track)}`).catch(() => {});
    if (event.type === 'TrackExceptionEvent') await api.say(room.textLaneId, `Could not play ${event.track.info.title}: ${event.exception.message}`).catch(() => {});
    if (event.type === 'WebSocketClosedEvent') await api.say(room.textLaneId, `Voice closed: ${event.reason}`).catch(() => {});
    if (event.type === 'TrackEndEvent' && (event.reason === 'finished' || event.reason === 'loadFailed')) {
      room.current = null;
      const next = room.tracks.shift();
      if (next) await start(event.guildId, room, next).catch((error) => api.say(room.textLaneId, `Could not start the next track: ${error.message}`));
    }
  });

  const commands = {
    help: async ({ reply }) => reply(HELP),
    play: async ({ userId, laneId, roomId, args, reply }) => {
      if (!args) return reply('Usage: !play <link or search>');
      const lane = await findVoiceLane(roomId, userId);
      if (!lane) return reply('Join a voice channel first.');
      const result = await veilink.loadTracks(/^https?:\/\//i.test(args) ? args : `ytsearch:${args}`);
      const track = result.loadType === 'track' ? result.data : result.loadType === 'search' ? result.data[0] : result.loadType === 'playlist' ? result.data.tracks[0] : null;
      if (!track) return reply(result.loadType === 'error' ? `Load failed: ${result.data.message}` : 'Nothing found.');
      const room = queue.get(roomId);
      room.textLaneId = laneId;
      if (room.current && room.voiceLaneId === lane.id) {
        room.tracks.push(track);
        return reply(`Queued #${room.tracks.length}: ${label(track)}`);
      }
      room.voiceLaneId = lane.id;
      room.laneType = lane.type === 'STAGE' ? 'STAGE' : 'ROOM';
      await reply(`Loading: ${label(track)}`);
      await start(roomId, room, track);
    },
    skip: async ({ roomId, reply }) => {
      const room = queue.get(roomId);
      const next = room.tracks.shift();
      if (!next) {
        await veilink.updatePlayer(roomId, { track: { encoded: null } });
        room.current = null;
        return reply('Skipped. The queue is empty.');
      }
      await start(roomId, room, next);
    },
    stop: async ({ roomId, reply }) => {
      const room = queue.get(roomId);
      room.tracks = [];
      room.current = null;
      await veilink.updatePlayer(roomId, { track: { encoded: null } });
      reply('Stopped and cleared the queue.');
    },
    pause: async ({ roomId, reply }) => { await veilink.updatePlayer(roomId, { paused: true }); reply('Paused.'); },
    resume: async ({ roomId, reply }) => { await veilink.updatePlayer(roomId, { paused: false }); reply('Resumed.'); },
    volume: async ({ roomId, args, reply }) => {
      const value = Number.parseInt(args, 10);
      if (!Number.isInteger(value) || value < 0 || value > 200) return reply('Usage: !volume <0-200>');
      await veilink.updatePlayer(roomId, { volume: value });
      reply(`Volume: ${value}`);
    },
    nightcore: async ({ roomId, reply }) => { await veilink.updatePlayer(roomId, { filters: { timescale: { speed: 1.2, pitch: 1.2 } } }); reply('Nightcore on.'); },
    normal: async ({ roomId, reply }) => { await veilink.updatePlayer(roomId, { filters: {} }); reply('Filters cleared.'); },
    queue: async ({ roomId, reply }) => {
      const room = queue.get(roomId);
      if (!room.current) return reply('Nothing is playing.');
      reply([`Now: ${label(room.current)}`, ...room.tracks.slice(0, 10).map((track, i) => `${i + 1}. ${label(track)}`)].join('\n'));
    },
    leave: async ({ roomId, reply }) => {
      queue.delete(roomId);
      await veilink.destroyPlayer(roomId).catch(() => {});
      reply('Left the voice channel.');
    },
  };

  return commands;
}
