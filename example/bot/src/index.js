import { io } from 'socket.io-client';
import { loadEnv } from './env.js';
import { createMusic } from './music.js';
import { createVeiledApi } from './veiledApi.js';
import { VeilinkClient } from './veilinkClient.js';

const PREFIX = process.env.BOT_PREFIX || '!';
const INTENTS_WITH_MESSAGE_CONTENT = 32733;

const env = loadEnv();
const api = createVeiledApi({ base: env.apiBase, token: env.token });
const { user } = await api.profile();
const { url: gatewayUrl } = await api.gateway();
env.gatewayUrl = gatewayUrl;

const gateway = io(gatewayUrl, { auth: { token: `Bot ${env.token}`, intents: INTENTS_WITH_MESSAGE_CONTENT }, transports: ['websocket'] });
const veilink = new VeilinkClient({ url: env.veilinkUrl, password: env.veilinkPassword, userId: user.id, gatewaySocket: gateway });
const commands = createMusic({ api, veilink, gateway, env });
const laneRooms = new Map();

async function roomOf(laneId) {
  if (!laneRooms.has(laneId)) laneRooms.set(laneId, (await api.lane(laneId))?.roomId);
  return laneRooms.get(laneId);
}

gateway.on('connect', () => console.log(`[bot] Gateway connected as ${user.username ?? user.id}. Socket ${gateway.id}. Prefix ${PREFIX}`));
gateway.on('connect_error', (error) => {
  if (/privileged gateway intent/i.test(error.message)) {
    console.error('[bot] Veiled has not approved the MESSAGE_CONTENT intent for this application. Prefix commands need it. Request it in the Veiled developer portal, then restart the bot.');
    process.exit(1);
  }
  console.error('[bot] Gateway connection failed:', error.message);
});
gateway.on('disconnect', (reason) => console.warn('[bot] Gateway disconnected:', reason));
veilink.on('ready', (ready) => console.log(`[bot] Veilink ready. Session ${ready.sessionId}, resumed ${ready.resumed}.`));
veilink.on('disconnected', () => console.warn('[bot] Veilink socket closed. Reconnecting.'));
veilink.on('error', (error) => console.error('[bot] Veilink error:', error.message));
veilink.on('event', (event) => console.log(`[bot] ${event.type} in ${event.guildId}${event.reason ? ` (${event.reason})` : ''}`));

gateway.on('MESSAGE_CREATE', async (message) => {
  if (message.author?.isBot || !message.content?.startsWith(PREFIX)) return;
  const [name, ...rest] = message.content.trim().slice(PREFIX.length).split(/\s+/);
  const command = commands[name?.toLowerCase()];
  if (!command) return;
  const reply = (content) => api.say(message.laneId, content, message.id).catch((error) => console.error('[bot] Reply failed:', error.message));
  try {
    const roomId = await roomOf(message.laneId);
    if (!roomId) return reply('Music works only in room channels.');
    const userId = message.author?.id ?? message.userId ?? message.authorId;
    await command({ userId, laneId: message.laneId, roomId, args: rest.join(' ').trim(), reply });
  } catch (error) {
    console.error(`[bot] ${PREFIX}${name} failed:`, error.message);
    reply(`Error: ${error.message}`);
  }
});

veilink.connect();

const shutdown = () => {
  gateway.disconnect();
  veilink.socket?.terminate();
  process.exit(0);
};
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
