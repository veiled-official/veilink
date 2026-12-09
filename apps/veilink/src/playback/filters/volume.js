import { clampNumber } from '../processing/pcm.js';
import { BaseFilter } from './BaseFilter.js';

export default class Volume extends BaseFilter {
  constructor() {
    super();
    this.gain = 1;
  }

  update(value) {
    this.gain = clampNumber(value, 0, 5, 1);
  }

  isActive() {
    return this.gain !== 1;
  }

  process(samples) {
    for (let i = 0; i < samples.length; i += 1) samples[i] *= this.gain;
    return samples;
  }
}
