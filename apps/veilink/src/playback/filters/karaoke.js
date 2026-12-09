import { clampNumber } from '../processing/pcm.js';
import { BaseFilter } from './BaseFilter.js';
import { Biquad } from './dsp/biquad.js';

export default class Karaoke extends BaseFilter {
  constructor() {
    super();
    this.enabled = false;
  }

  update(settings) {
    this.enabled = Boolean(settings && typeof settings === 'object');
    if (!this.enabled) return;
    this.level = clampNumber(settings.level, 0, 1, 1);
    this.monoLevel = clampNumber(settings.monoLevel, 0, 1, 1);
    const band = clampNumber(settings.filterBand, 20, 20000, 220);
    const width = clampNumber(settings.filterWidth, 1, 20000, 100);
    this.band = new Biquad().bandpass(band, band / width);
  }

  isActive() {
    return this.enabled;
  }

  process(samples) {
    return this.forEachFrame(samples, (l, r) => {
      const kept = this.band.process((l + r) / 2) * this.monoLevel;
      return [l - r * this.level + kept, r - l * this.level + kept];
    });
  }
}
