import { randomInt } from 'node:crypto';
import { RtpHeader, RtpPacket } from 'werift';
import { FRAME_SAMPLES } from '../constants.js';

export const OPUS_PAYLOAD_TYPE = 111;

export class RtpPacketizer {
  constructor({ ssrc = randomInt(0, 0xffffffff), sequenceNumber = randomInt(0, 0xffff), timestamp = randomInt(0, 0xffffffff) } = {}) {
    this.ssrc = ssrc >>> 0;
    this.sequenceNumber = sequenceNumber & 0xffff;
    this.timestamp = timestamp >>> 0;
  }

  packetize(payload) {
    const header = new RtpHeader({
      version: 2,
      payloadType: OPUS_PAYLOAD_TYPE,
      sequenceNumber: this.sequenceNumber,
      timestamp: this.timestamp,
      ssrc: this.ssrc,
    });
    this.sequenceNumber = (this.sequenceNumber + 1) & 0xffff;
    this.timestamp = (this.timestamp + FRAME_SAMPLES) >>> 0;
    return new RtpPacket(header, payload);
  }

  skip(frames) {
    this.timestamp = (this.timestamp + FRAME_SAMPLES * frames) >>> 0;
  }
}
