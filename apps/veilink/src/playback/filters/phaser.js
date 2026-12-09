import { SAMPLE_RATE } from '../../constants.js';
import { clampNumber } from '../processing/pcm.js';
import { BaseFilter } from './BaseFilter.js';
import { Lfo } from './dsp/lfo.js';

export default class Phaser extends BaseFilter {
  constructor() {
    super();
    this.mix = 0;
    this.lfo = new Lfo();
  }

  update(settings) {
    this.stages = Math.round(clampNumber(settings?.stages, 2, 12, 4));
    this.lfo.frequency = clampNumber(settings?.rate, 0.01, 20, 0.5);
    this.depth = clampNumber(settings?.depth, 0, 1, 1);
    this.feedback = clampNumber(settings?.feedback, 0, 0.9, 0.3);
    this.minFrequency = clampNumber(settings?.minFrequency, 20, 20000, 100);
    this.maxFrequency = clampNumber(settings?.maxFrequency, this.minFrequency, 20000, 2500);
    this.mix = settings ? clampNumber(settings.mix, 0, 1, 0.5) : 0;
    this.state = [new Float64Array(this.stages), new Float64Array(this.stages)];
    this.last = [0, 0];
  }

  isActive() {
    return this.mix > 0;
  }

  stage(channel, input, coefficient) {
    const state = this.state[channel];
    let x = input + this.last[channel] * this.feedback;
    for (let i = 0; i < this.stages; i += 1) {
      const y = coefficient * x + state[i];
      state[i] = x - coefficient * y;
      x = y;
    }
    this.last[channel] = x;
    return x;
  }

  process(samples) {
    return this.forEachFrame(samples, (l, r) => {
      const sweep = 0.5 * (1 + this.lfo.next()) * this.depth;
      const frequency = this.minFrequency + (this.maxFrequency - this.minFrequency) * sweep;
      const t = Math.tan((Math.PI * frequency) / SAMPLE_RATE);
      const coefficient = (t - 1) / (t + 1);
      return [
        l * (1 - this.mix) + this.stage(0, l, coefficient) * this.mix,
        r * (1 - this.mix) + this.stage(1, r, coefficient) * this.mix,
      ];
    });
  }
}
