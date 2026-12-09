import OpusScript from 'opusscript';
import { CHANNELS, FRAME_SAMPLES, SAMPLE_RATE } from '../../constants.js';

export class OpusEncoder {
  constructor({ bitrate = 96000 } = {}) {
    this.encoder = new OpusScript(SAMPLE_RATE, CHANNELS, OpusScript.Application.AUDIO);
    this.encoder.setBitrate(bitrate);
  }

  encode(pcm) {
    return Buffer.from(this.encoder.encode(pcm, FRAME_SAMPLES));
  }

  decode(packet) {
    return Buffer.from(this.encoder.decode(packet));
  }

  close() {
    this.encoder?.delete();
    this.encoder = null;
  }
}
