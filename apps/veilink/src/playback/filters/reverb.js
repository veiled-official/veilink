import { SAMPLE_RATE } from '../../constants.js';
import { clampNumber } from '../processing/pcm.js';
import { BaseFilter } from './BaseFilter.js';

const COMBS = [1116, 1188, 1277, 1356];
const ALLPASSES = [556, 441];
const SPREAD = 23;
const scale = (n) => Math.max(1, Math.floor((n * SAMPLE_RATE) / 44100));

class Comb {
  constructor(size) {
    this.buffer = new Float32Array(size);
    this.index = 0;
    this.store = 0;
  }

  process(input, feedback, damping) {
    const output = this.buffer[this.index];
    this.store = output * (1 - damping) + this.store * damping;
    this.buffer[this.index] = input + this.store * feedback;
    this.index = (this.index + 1) % this.buffer.length;
    return output;
  }
}

class Allpass {
  constructor(size) {
    this.buffer = new Float32Array(size);
    this.index = 0;
  }

  process(input) {
    const buffered = this.buffer[this.index];
    this.buffer[this.index] = input + buffered * 0.5;
    this.index = (this.index + 1) % this.buffer.length;
    return buffered - input;
  }
}

export default class Reverb extends BaseFilter {
  constructor() {
    super();
    this.mix = 0;
    this.channels = [0, SPREAD].map((offset) => ({
      combs: COMBS.map((n) => new Comb(scale(n + offset))),
      allpasses: ALLPASSES.map((n) => new Allpass(scale(n + offset))),
    }));
  }

  update(settings) {
    this.feedback = 0.7 + clampNumber(settings?.roomSize, 0, 1, 0.5) * 0.28;
    this.damping = clampNumber(settings?.damping, 0, 1, 0.5) * 0.4;
    this.wet = clampNumber(settings?.wetLevel, 0, 1, 0.33);
    this.dry = clampNumber(settings?.dryLevel, 0, 1, 0.7);
    this.width = clampNumber(settings?.width, 0, 1, 1);
    this.mix = settings ? clampNumber(settings.mix, 0, 1, 0.5) : 0;
  }

  isActive() {
    return this.mix > 0;
  }

  wetSample(channel, input) {
    let out = 0;
    for (const comb of channel.combs) out += comb.process(input, this.feedback, this.damping);
    for (const allpass of channel.allpasses) out = allpass.process(out);
    return out * 0.25;
  }

  process(samples) {
    const w1 = this.wet * (this.width / 2 + 0.5);
    const w2 = this.wet * ((1 - this.width) / 2);
    return this.forEachFrame(samples, (l, r) => {
      const input = (l + r) * 0.5;
      const wl = this.wetSample(this.channels[0], input);
      const wr = this.wetSample(this.channels[1], input);
      const outL = wl * w1 + wr * w2 + l * this.dry;
      const outR = wr * w1 + wl * w2 + r * this.dry;
      return [l * (1 - this.mix) + outL * this.mix, r * (1 - this.mix) + outR * this.mix];
    });
  }
}
