import { FRAME_MS, FRAME_SAMPLES } from '../constants.js';
import { OpusEncoder } from './opus/opusEncoder.js';
import { PcmStream } from './pcmStream.js';
import { floatToS16le, s16leToFloat } from './processing/pcm.js';
import { StereoFifo } from './processing/stereoFifo.js';

export class AudioPipeline {
  constructor({ streamInput, filters, getVolume, startMs = 0, playback = {}, binaries = {}, spawn, encoder }) {
    this.filters = filters;
    this.getVolume = getVolume ?? (() => 100);
    this.startMs = startMs;
    this.inputFrames = 0;
    this.output = new StereoFifo();
    this.encoder = encoder ?? new OpusEncoder({ bitrate: playback.opusBitrate });
    this.stream = new PcmStream(streamInput, {
      ffmpeg: binaries.ffmpeg,
      spawn,
      startMs,
      startBufferFrames: playback.startBufferFrames,
      maxBufferFrames: playback.maxBufferFrames,
      resumeBufferFrames: playback.resumeBufferFrames,
    });
  }

  start() {
    this.stream.start();
    return this;
  }

  on(event, listener) {
    this.stream.on(event, listener);
    return this;
  }

  get positionMs() {
    return this.startMs + this.inputFrames * FRAME_MS;
  }

  needsProcessing() {
    return this.filters.isActive || this.getVolume() !== 100 || this.output.frames > 0;
  }

  nextPacket() {
    if (!this.needsProcessing()) {
      const frame = this.stream.readFrame();
      if (frame === null || frame === 'end') return frame === null ? 'underrun' : 'end';
      this.inputFrames += 1;
      return this.encoder.encode(frame);
    }
    while (this.output.frames < FRAME_SAMPLES) {
      const frame = this.stream.readFrame();
      if (frame === null) return 'underrun';
      if (frame === 'end') {
        if (this.output.frames === 0) return 'end';
        this.output.push(new Float32Array((FRAME_SAMPLES - this.output.frames) * 2));
        break;
      }
      this.inputFrames += 1;
      const floats = s16leToFloat(frame);
      this.output.push(this.filters.isActive ? this.filters.process(floats) : floats);
    }
    const samples = this.output.shift(FRAME_SAMPLES);
    const gain = this.getVolume() / 100;
    if (gain !== 1) for (let i = 0; i < samples.length; i += 1) samples[i] *= gain;
    return this.encoder.encode(floatToS16le(samples));
  }

  close() {
    this.stream.close();
    this.encoder.close();
  }
}
