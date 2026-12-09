import { clampNumber } from '../processing/pcm.js';
import { BaseFilter } from './BaseFilter.js';

export default class ChannelMix extends BaseFilter {
  constructor() {
    super();
    this.update(null);
  }

  update(settings) {
    this.ll = clampNumber(settings?.leftToLeft, 0, 1, 1);
    this.lr = clampNumber(settings?.leftToRight, 0, 1, 0);
    this.rl = clampNumber(settings?.rightToLeft, 0, 1, 0);
    this.rr = clampNumber(settings?.rightToRight, 0, 1, 1);
  }

  isActive() {
    return this.ll !== 1 || this.lr !== 0 || this.rl !== 0 || this.rr !== 1;
  }

  process(samples) {
    return this.forEachFrame(samples, (l, r) => [l * this.ll + r * this.rl, l * this.lr + r * this.rr]);
  }
}
