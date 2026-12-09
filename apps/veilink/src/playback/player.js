import { EndReasons, FRAME_MS, GatewayEvents, GatewayOps, Severity } from '../constants.js';
import { logger } from '../utils/logger.js';
import { AudioPipeline } from './audioPipeline.js';
import { Pacer } from './pacer.js';
import { PlayerVoice } from './playerVoice.js';
import { FiltersManager } from './processing/filtersManager.js';

export class Player {
  constructor({ guildId, session, sources, config, frameStats, createPipeline, createPacer, createConnection }) {
    this.guildId = guildId;
    this.session = session;
    this.sources = sources;
    this.config = config;
    this.frameStats = frameStats ?? { sent: 0, nulled: 0 };
    this.createPipeline = createPipeline ?? ((options) => new AudioPipeline(options));
    this.createPacer = createPacer ?? ((onTick) => new Pacer(onTick));
    this.filters = new FiltersManager();
    this.voice = new PlayerVoice({ player: this, session, config, createConnection });
    this.track = null;
    this.volume = 100;
    this.paused = false;
    this.position = 0;
    this.endTime = null;
    this.pipeline = null;
    this.pacer = null;
    this.generation = 0;
    this.started = false;
    this.stallMs = 0;
    this.stuckReported = false;
  }

  get positionMs() {
    return this.pipeline ? this.pipeline.positionMs : this.position;
  }

  get isPlaying() {
    return Boolean(this.track) && !this.paused;
  }

  sendEvent(type, payload) {
    this.session.send({ op: GatewayOps.EVENT, type, guildId: this.guildId, ...payload });
  }

  sendUpdate() {
    this.session.send({
      op: GatewayOps.PLAYER_UPDATE,
      guildId: this.guildId,
      state: { time: Date.now(), position: this.track ? Math.round(this.positionMs) : 0, connected: this.voice.connected, ping: this.voice.ping },
    });
  }

  async play(track, { startTime, endTime, noReplace = false } = {}) {
    if (noReplace && this.track) {
      logger('debug', 'Player', `play() skipped for guild ${this.guildId}: noReplace is set and a track is playing.`);
      return false;
    }
    logger('debug', 'Player', `play() called for guild ${this.guildId}: "${track.info.title}" by ${track.info.author} (${track.info.sourceName}) from ${Math.max(0, startTime ?? 0)} ms.`);
    if (this.track) this.endTrack(EndReasons.REPLACED);
    this.track = track;
    this.started = false;
    this.position = Math.max(0, startTime ?? 0);
    this.endTime = typeof endTime === 'number' ? endTime : null;
    if (this.voice.connected) await this.startPipeline(this.position);
    else logger('debug', 'Player', `Guild ${this.guildId} has no voice connection. Playback starts after voice connects.`);
    return true;
  }

  async startPipeline(startMs) {
    const generation = ++this.generation;
    const track = this.track;
    this.closePipeline();
    let streamInput;
    try {
      streamInput = await this.sources.getStreamInput(track.info);
    } catch (error) {
      if (generation === this.generation) this.failTrack(error);
      return;
    }
    if (generation !== this.generation || this.track !== track) return;
    logger('debug', 'Player', `Got stream input for guild ${this.guildId}. Starting the pipeline at ${startMs} ms.`);
    const pipeline = this.createPipeline({
      streamInput,
      filters: this.filters,
      getVolume: () => this.volume,
      startMs: track.info.isSeekable ? startMs : 0,
      playback: this.config.playback,
      binaries: this.config.binaries,
    });
    this.pipeline = pipeline;
    this.pacer = this.createPacer(() => this.tick(pipeline));
    pipeline.on('ready', () => {
      if (this.pipeline !== pipeline) return;
      if (!this.started) {
        this.started = true;
        logger('info', 'Player', `Now playing in guild ${this.guildId}: "${this.track.info.title}" by ${this.track.info.author} (${this.track.info.sourceName}).`);
        this.sendEvent(GatewayEvents.TRACK_START, { track: this.track });
      }
      if (!this.paused) this.pacer.start();
    });
    pipeline.on('error', (error) => {
      if (this.pipeline === pipeline) this.failTrack(error);
    });
    pipeline.start();
  }

  tick(pipeline) {
    if (this.pipeline !== pipeline) return 'end';
    const packet = pipeline.nextPacket();
    if (packet === 'end') {
      queueMicrotask(() => this.endTrack(EndReasons.FINISHED));
      return 'end';
    }
    if (packet === 'underrun') {
      this.frameStats.nulled += 1;
      this.checkStuck();
      return 'underrun';
    }
    this.stallMs = 0;
    this.stuckReported = false;
    if (this.voice.sendOpus(packet)) this.frameStats.sent += 1;
    else this.frameStats.nulled += 1;
    if (this.endTime !== null && pipeline.positionMs >= this.endTime) {
      queueMicrotask(() => this.endTrack(EndReasons.FINISHED));
      return 'end';
    }
    return 'ok';
  }

  checkStuck() {
    this.stallMs += FRAME_MS;
    const threshold = this.config.playback.trackStuckThresholdMs;
    if (this.stallMs >= threshold && !this.stuckReported) {
      this.stuckReported = true;
      logger('warn', 'Player', `Track stuck in guild ${this.guildId} for ${this.stallMs} ms: "${this.track?.info.title}".`);
      this.sendEvent(GatewayEvents.TRACK_STUCK, { track: this.track, thresholdMs: threshold });
    }
  }

  failTrack(error) {
    if (!this.track) return;
    logger('warn', 'Player', `Track failed in ${this.guildId}: ${error.message}`);
    this.sendEvent(GatewayEvents.TRACK_EXCEPTION, {
      track: this.track,
      exception: { message: error.message, severity: Severity.FAULT, cause: error.message, causeStackTrace: error.stack ?? '' },
    });
    this.endTrack(EndReasons.LOAD_FAILED);
  }

  endTrack(reason) {
    const track = this.track;
    if (!track) return;
    this.generation += 1;
    this.closePipeline();
    this.track = null;
    this.position = 0;
    this.endTime = null;
    logger('info', 'Player', `Track ended in guild ${this.guildId} with reason ${reason}: "${track.info.title}".`);
    this.sendEvent(GatewayEvents.TRACK_END, { track, reason });
  }

  closePipeline() {
    if (this.pipeline) this.position = this.pipeline.positionMs;
    this.pacer?.stop();
    this.pipeline?.close();
    this.pacer = null;
    this.pipeline = null;
  }

  stop() {
    this.endTrack(EndReasons.STOPPED);
  }

  setPaused(paused) {
    if (this.paused !== paused) logger('debug', 'Player', `Guild ${this.guildId} ${paused ? 'paused' : 'resumed'}.`);
    this.paused = paused;
    if (!this.pacer || !this.pipeline?.stream?.ready) return;
    if (paused) this.pacer.pause();
    else this.pacer.resume();
  }

  async seek(position, endTime) {
    if (endTime !== undefined) this.endTime = endTime === null ? null : endTime;
    if (!this.track || !this.track.info.isSeekable || position === undefined) return;
    this.position = Math.max(0, Math.min(position, this.track.info.length || position));
    logger('debug', 'Player', `Seek in guild ${this.guildId} to ${this.position} ms.`);
    if (this.voice.connected) await this.startPipeline(this.position);
  }

  setVolume(volume) {
    this.volume = Math.max(0, Math.min(1000, Math.round(volume)));
    logger('debug', 'Player', `Volume in guild ${this.guildId} set to ${this.volume}.`);
  }

  setFilters(filters) {
    this.filters.update(filters);
    logger('debug', 'Filters', () => `Filters in guild ${this.guildId}: ${Object.keys(this.filters.toJSON()).filter((key) => key !== 'pluginFilters').join(', ') || 'none'}.`);
  }

  async updateVoice(voice) {
    await this.voice.update(voice);
  }

  onVoiceConnected() {
    this.sendUpdate();
    if (this.track && !this.pipeline) void this.startPipeline(this.position);
  }

  onVoiceClosed(code, reason, byRemote) {
    logger(code === 1000 ? 'info' : 'warn', 'Voice', `Voice closed for guild ${this.guildId}. Code ${code}, by remote: ${byRemote}. ${reason}`);
    this.closePipeline();
    this.sendEvent(GatewayEvents.WEBSOCKET_CLOSED, { code, reason, byRemote });
  }

  async destroy() {
    if (this.track) this.endTrack(EndReasons.CLEANUP);
    this.closePipeline();
    await this.voice.disconnect();
  }

  toJSON() {
    return {
      guildId: this.guildId,
      track: this.track ? { ...this.track, info: { ...this.track.info, position: Math.round(this.positionMs) } } : null,
      volume: this.volume,
      paused: this.paused,
      state: { time: Date.now(), position: this.track ? Math.round(this.positionMs) : 0, connected: this.voice.connected, ping: this.voice.ping },
      voice: this.voice.toJSON(),
      filters: this.filters.toJSON(),
    };
  }
}
