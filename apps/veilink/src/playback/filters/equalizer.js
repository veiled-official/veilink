import { clampNumber } from '../processing/pcm.js';
import { BaseFilter } from './BaseFilter.js';
import { Biquad } from './dsp/biquad.js';

export const EQ_FREQUENCIES = [25, 40, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000];
const Q = 1.4;

export function gainToDb(gain) {
  return 20 * Math.log10(Math.max(0.01, 1 + 4 * gain));
}

export default class Equalizer extends BaseFilter {
  constructor() {
    super();
    this.gains = new Array(EQ_FREQUENCIES.length).fill(0);
    this.filters = [];
  }

  update(bands) {
    this.gains.fill(0);
    for (const entry of Array.isArray(bands) ? bands : []) {
      if (!Number.isInteger(entry?.band) || entry.band < 0 || entry.band >= EQ_FREQUENCIES.length) continue;
      this.gains[entry.band] = clampNumber(entry.gain, -0.25, 1, 0);
    }
    this.filters = [];
    this.gains.forEach((gain, band) => {
      if (gain === 0) return;
      const db = gainToDb(gain);
      this.filters.push([new Biquad().peaking(EQ_FREQUENCIES[band], Q, db), new Biquad().peaking(EQ_FREQUENCIES[band], Q, db)]);
    });
  }

  isActive() {
    return this.filters.length > 0;
  }

  process(samples) {
    return this.forEachFrame(samples, (left, right) => {
      let l = left;
      let r = right;
      for (const [fl, fr] of this.filters) {
        l = fl.process(l);
        r = fr.process(r);
      }
      return [l, r];
    });
  }
}
