import { logger } from '../utils/logger.js';
import { maskSecret } from '../utils/redact.js';
import { RelaySignaling } from '../voice/relaySignaling.js';
import { VeiledVoiceConnection } from '../voice/veiledVoiceConnection.js';

const isUrl = (value, protocols) => {
  try {
    return protocols.includes(new URL(value).protocol);
  } catch {
    return false;
  }
};

export function validateVoicePayload(voice) {
  if (!voice || typeof voice !== 'object' || Array.isArray(voice)) return { error: 'voice must be an object.' };
  const { token, laneId, apiBase, gatewayUrl, sessionId, laneType } = voice;
  if (typeof token !== 'string' || !/^[^.\s]+\.[^.\s]+$/.test(token.replace(/^Bot\s+/i, ''))) return { error: 'voice.token must be a bot token in the form <applicationId>.<secret>.' };
  if (typeof laneId !== 'string' || !laneId.trim() || laneId.length > 128) return { error: 'voice.laneId is required.' };
  if (typeof apiBase !== 'string' || !isUrl(apiBase, ['http:', 'https:'])) return { error: 'voice.apiBase must be an http or https URL.' };
  if (typeof gatewayUrl !== 'string' || !isUrl(gatewayUrl, ['http:', 'https:', 'ws:', 'wss:'])) return { error: 'voice.gatewayUrl must be an http, https, ws or wss URL.' };
  if (typeof sessionId !== 'string' || !sessionId.trim() || sessionId.length > 128) return { error: 'voice.sessionId must be the id of the bot gateway socket.' };
  if (laneType !== undefined && laneType !== 'ROOM' && laneType !== 'STAGE') return { error: 'voice.laneType must be ROOM or STAGE.' };
  return { voice: { token: token.replace(/^Bot\s+/i, ''), laneId, apiBase, gatewayUrl, sessionId, laneType: laneType ?? 'ROOM' } };
}

export class PlayerVoice {
  constructor({ player, session, config, createConnection }) {
    this.player = player;
    this.session = session;
    this.config = config;
    this.createConnection = createConnection ?? ((options) => new VeiledVoiceConnection(options));
    this.voice = null;
    this.connection = null;
    this.signaling = null;
    this.ping = -1;
  }

  get connected() {
    return Boolean(this.connection?.connected);
  }

  sameTarget(voice) {
    const current = this.voice;
    return current && current.token === voice.token && current.laneId === voice.laneId && current.sessionId === voice.sessionId && current.apiBase === voice.apiBase;
  }

  async update(voice) {
    if (this.sameTarget(voice) && this.connection && this.connection.state !== 'closed') {
      logger('debug', 'Voice', `Voice update for guild ${this.player.guildId} matches the current lane. Veilink kept the connection.`);
      return;
    }
    logger('debug', 'Voice', `Connecting guild ${this.player.guildId} to ${voice.laneType} lane ${voice.laneId} at ${voice.apiBase}. Bot socket ${voice.sessionId}, token ${maskSecret(voice.token)}.`);
    this.player.closePipeline();
    await this.disconnect();
    this.voice = voice;
    const signaling = new RelaySignaling({ session: this.session, guildId: this.player.guildId, socketId: voice.sessionId, timeoutMs: this.config.voice.signalTimeoutMs });
    const connection = this.createConnection({
      api: voice.apiBase,
      token: voice.token,
      botUserId: this.session.userId,
      lane: { id: voice.laneId, type: voice.laneType },
      signaling,
      options: this.config.voice,
    });
    this.signaling = signaling;
    this.connection = connection;
    const drop = (code, reason, byRemote) => {
      if (this.connection !== connection) return;
      this.connection = null;
      this.ping = -1;
      this.player.onVoiceClosed(code, reason, byRemote);
    };
    connection.on('failed', (error) => drop(4006, error.message, true));
    connection.on('closed', () => {
      if (connection.wasConnected) drop(1000, 'Voice connection closed.', false);
    });
    const started = Date.now();
    connection.join().then(() => {
      if (this.connection !== connection) return;
      this.ping = Date.now() - started;
      logger('info', 'Voice', `Voice connected for guild ${this.player.guildId} in lane ${voice.laneId} after ${this.ping} ms.`);
      this.player.onVoiceConnected();
    }).catch((error) => drop(4000, `Voice join failed: ${error.message}`, false));
  }

  sendOpus(packet) {
    return this.connection?.sendOpus(packet) ?? false;
  }

  async disconnect() {
    const connection = this.connection;
    const signaling = this.signaling;
    this.connection = null;
    this.signaling = null;
    this.ping = -1;
    if (connection) {
      logger('debug', 'Voice', `Leaving lane ${this.voice?.laneId} for guild ${this.player.guildId}.`);
      await connection.leave().catch(() => {});
    }
    signaling?.close();
  }

  toJSON() {
    if (!this.voice) return { laneId: null, apiBase: null, gatewayUrl: null, sessionId: null, laneType: null, connected: false, ping: -1, signaling: 'relay' };
    const { laneId, apiBase, gatewayUrl, sessionId, laneType } = this.voice;
    return { laneId, apiBase, gatewayUrl, sessionId, laneType, connected: this.connected, ping: this.ping, signaling: 'relay' };
  }
}
