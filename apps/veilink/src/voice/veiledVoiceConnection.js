import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { MediaStreamTrack, RTCPeerConnection } from 'werift';
import { logger } from '../utils/logger.js';
import { fetchVeiledIceServers } from './iceServers.js';
import { RtpPacketizer } from './rtpPacketizer.js';
import { waitForObservableState } from './voiceWait.js';

const DEFAULTS = { iceGatherTimeoutMs: 1500, iceConnectTimeoutMs: 10000, produceMaxAttempts: 20, produceRetryDelayMs: 250, disconnectGraceMs: 5000, reconnectAttempts: 5, reconnectDelayMs: 2000 };

export class VeiledVoiceConnection extends EventEmitter {
  constructor({ api, token, botUserId, lane, signaling, options = {}, dependencies = {} }) {
    super();
    this.api = api.replace(/\/+$/, '');
    this.token = token;
    this.botUserId = botUserId;
    this.lane = lane;
    this.callType = lane.type === 'STAGE' ? 'STAGE' : 'ROOM';
    this.signaling = signaling;
    this.options = { ...DEFAULTS, ...options };
    this.signalingSessionId = randomUUID();
    this.packetizer = new RtpPacketizer();
    this.state = 'idle';
    this.wasConnected = false;
    this.fetcher = dependencies.fetch ?? globalThis.fetch;
    this.createPeerConnection = dependencies.createPeerConnection ?? ((config) => new RTCPeerConnection(config));
    this.createTrack = dependencies.createMediaStreamTrack ?? ((init) => new MediaStreamTrack(init));
    this.fetchIceServers = dependencies.fetchIceServers ?? fetchVeiledIceServers;
    this.sleep = dependencies.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.onIce = (data) => {
      if (data?.callId && data.callId !== this.lane.id) return;
      this.pc?.addIceCandidate(data.candidate).catch(() => {});
    };
    this.onMigrated = (data) => {
      if (data?.callId && data.callId !== this.lane.id) return;
      void this.reconnect('the SFU moved this call');
    };
    this.onGatewayDisconnect = (reason) => this.fail(new Error(`The bot gateway disconnected (${reason || 'unknown reason'}).`));
  }

  get connected() {
    return this.state === 'connected';
  }

  async join() {
    if (this.state !== 'idle') throw new Error('This voice connection was already used. Create a new one.');
    this.state = 'connecting';
    this.signaling.on('voice:ice-candidate', this.onIce);
    this.signaling.on('voice:sfu-migrated', this.onMigrated);
    this.signaling.on('gateway:disconnect', this.onGatewayDisconnect);
    try {
      await this.rest('/voice/join', { laneId: this.lane.id, sessionId: this.signaling.id, isMuted: false, isDeafened: false });
      this.log('Joined the lane over REST.');
      await this.negotiate();
      await this.publishAudio();
      this.log('Audio producer is ready.');
      if (this.state !== 'connecting') throw new Error('The voice connection closed while joining.');
      this.state = 'connected';
      this.wasConnected = true;
      this.watchMedia(this.pc);
      this.emit('connected');
    } catch (error) {
      logger('warn', 'Voice', `Lane ${this.lane.id}: join failed: ${error.message}`);
      await this.leave();
      throw error;
    }
  }

  log(message) {
    logger('debug', 'Voice', `Lane ${this.lane.id}: ${message}`);
  }

  async rest(path, body) {
    const response = await this.fetcher(`${this.api}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bot ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.error || `HTTP ${response.status} on ${path}`);
    return data;
  }

  async negotiate() {
    const iceServers = await this.fetchIceServers({ api: this.api, token: this.token, laneId: this.lane.id, fetcher: this.fetcher });
    if (this.state !== 'connecting' && this.state !== 'reconnecting') throw new Error('The voice connection closed while joining.');
    this.log(`Got ${iceServers?.length ?? 0} ICE servers.`);
    this.pc = this.createPeerConnection({ iceServers });
    this.track = this.createTrack({ kind: 'audio' });
    this.transceiver = this.pc.addTransceiver('audio', { direction: 'sendrecv' });
    this.transceiver.sender.registerTrack(this.track);
    await this.pc.setLocalDescription(await this.pc.createOffer());
    await this.waitForIceGathering();
    const response = await this.signaling.emitWithAck('voice:join-sfu', {
      callId: this.lane.id,
      userId: this.botUserId,
      offerSdp: this.pc.localDescription.sdp,
      callType: this.callType,
      sessionId: this.signalingSessionId,
    });
    if (!response?.answerSdp) throw new Error('The SFU did not return an answer.');
    this.dbSessionId = response.sessionId;
    this.log('The SFU returned an SDP answer.');
    await this.pc.setRemoteDescription({ type: 'answer', sdp: response.answerSdp });
    await this.waitForIceConnected();
    this.log(`ICE ${this.pc.iceConnectionState}.`);
    this.signaling.emit('voice:state-change', { sessionId: this.dbSessionId, signalingSessionId: this.signalingSessionId, state: 'CONNECTED' });
  }

  waitForIceGathering() {
    if (this.pc.iceGatheringState === 'complete') return Promise.resolve();
    return waitForObservableState(this.pc.iceGatheringStateChange, {
      isReady: (state) => state === 'complete' || this.pc.iceGatheringState === 'complete',
      isFailure: () => false,
      timeoutMs: this.options.iceGatherTimeoutMs,
      timeoutMessage: 'ICE gathering timed out.',
      failureMessage: () => 'ICE gathering failed.',
    }).catch(() => {});
  }

  waitForIceConnected() {
    return waitForObservableState(this.pc.iceConnectionStateChange, {
      isReady: () => ['connected', 'completed'].includes(this.pc.iceConnectionState),
      isFailure: (state) => state === 'failed' || state === 'closed',
      timeoutMs: this.options.iceConnectTimeoutMs,
      timeoutMessage: 'The media connection timed out.',
      failureMessage: (state) => `ICE ${state}.`,
    });
  }

  async publishAudio() {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.signaling.emitWithAck('voice:produce', {
          callId: this.lane.id,
          callType: this.callType,
          trackId: this.track.id,
          kind: 'audio',
          mid: this.transceiver.mid,
          source: 'audio',
        });
      } catch (error) {
        if (!error.message.includes('MID is not available') || attempt >= this.options.produceMaxAttempts) throw error;
        this.log(`MID is not available yet. Retry ${attempt} of ${this.options.produceMaxAttempts}.`);
        await this.sleep(this.options.produceRetryDelayMs);
      }
    }
  }

  watchMedia(pc) {
    let timer = null;
    pc.iceConnectionStateChange.subscribe((state) => {
      if (pc !== this.pc || this.state !== 'connected') return;
      clearTimeout(timer);
      if (state === 'failed') void this.reconnect('the media connection failed');
      else if (state === 'disconnected') {
        timer = setTimeout(() => {
          if (pc === this.pc && pc.iceConnectionState === 'disconnected') void this.reconnect('the media connection was lost');
        }, this.options.disconnectGraceMs);
        timer.unref?.();
      }
    });
  }

  reconnect(reason) {
    if (this.state !== 'connected') return this.reconnecting ?? Promise.resolve();
    this.state = 'reconnecting';
    logger('warn', 'Voice', `Lane ${this.lane.id}: reconnecting audio because ${reason}.`);
    this.reconnecting = (async () => {
      for (let attempt = 1; attempt <= this.options.reconnectAttempts; attempt += 1) {
        if (this.state !== 'reconnecting') return;
        try {
          const previous = this.pc;
          this.pc = null;
          await previous?.close()?.catch?.(() => {});
          this.signalingSessionId = randomUUID();
          await this.negotiate();
          await this.publishAudio();
          if (this.state !== 'reconnecting') return;
          this.state = 'connected';
          this.watchMedia(this.pc);
          logger('info', 'Voice', `Lane ${this.lane.id}: audio reconnected.`);
          this.emit('reconnected');
          return;
        } catch (error) {
          logger('warn', 'Voice', `Lane ${this.lane.id}: audio reconnect ${attempt} of ${this.options.reconnectAttempts} failed: ${error.message}`);
          await this.sleep(this.options.reconnectDelayMs * attempt);
        }
      }
      if (this.state === 'reconnecting') this.fail(new Error(`Could not reconnect audio after ${reason}.`));
    })().finally(() => { this.reconnecting = null; });
    return this.reconnecting;
  }

  sendOpus(payload) {
    if (this.state !== 'connected') return false;
    this.track.writeRtp(this.packetizer.packetize(payload));
    return true;
  }

  fail(error) {
    if (this.state === 'closed' || this.state === 'leaving') return;
    this.emit('failed', error);
    void this.leave();
  }

  async leave() {
    if (this.state === 'closed' || this.state === 'leaving') return;
    this.state = 'leaving';
    this.signaling.off('voice:ice-candidate', this.onIce);
    this.signaling.off('voice:sfu-migrated', this.onMigrated);
    this.signaling.off('gateway:disconnect', this.onGatewayDisconnect);
    try {
      this.signaling.emit('voice:leave-sfu', { callId: this.lane.id, callType: this.callType });
    } catch {}
    await this.rest('/voice/leave', { laneId: this.lane.id, sessionId: this.signaling.id }).catch(() => {});
    await this.pc?.close()?.catch?.(() => {});
    this.state = 'closed';
    this.emit('closed');
  }
}
