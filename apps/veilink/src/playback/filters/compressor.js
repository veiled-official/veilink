import { SAMPLE_RATE } from '../../constants.js';
import { clampNumber } from '../processing/pcm.js';
import { BaseFilter } from './BaseFilter.js';

const dbToGain = (db) => 10 ** (db / 20);

export default class Compressor extends BaseFilter {
  constructor() {
    super();
    this.enabled = false;
    this.envelope = 0;
  }

  update(settings) {
    this.enabled = Boolean(settings && typeof settings === 'object');
    this.threshold = dbToGain(clampNumber(settings?.threshold, -60, 0, -20));
    this.ratio = clampNumber(settings?.ratio, 1, 20, 4);
    this.attack = Math.exp(-1 / (clampNumber(settings?.attack, 0.001, 1, 0.01) * SAMPLE_RATE));
    this.release = Math.exp(-1 / (clampNumber(settings?.release, 0.01, 5, 0.1) * SAMPLE_RATE));
    this.makeup = dbToGain(clampNumber(settings?.makeupGain ?? settings?.gain, -24, 24, 0));
  }

  isActive() {
    return this.enabled;
  }

  process(samples) {
    return this.forEachFrame(samples, (l, r) => {
      const level = Math.max(Math.abs(l), Math.abs(r));
      const coefficient = level > this.envelope ? this.attack : this.release;
      this.envelope = coefficient * this.envelope + (1 - coefficient) * level;
      let gain = 1;
      if (this.envelope > this.threshold) {
        const over = this.envelope / this.threshold;
        gain = over ** (1 / this.ratio - 1);
      }
      return [l * gain * this.makeup, r * gain * this.makeup];
    });
  }
}
