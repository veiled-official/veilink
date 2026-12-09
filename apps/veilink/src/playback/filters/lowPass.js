import { clampNumber } from '../processing/pcm.js';
import { BaseFilter } from './BaseFilter.js';

export default class LowPass extends BaseFilter {
  constructor() {
    super();
    this.smoothing = 1;
    this.left = 0;
    this.right = 0;
  }

  update(settings) {
    this.smoothing = clampNumber(settings?.smoothing, 1, 1000, 20);
    if (!settings) this.smoothing = 1;
  }

  isActive() {
    return this.smoothing > 1;
  }

  process(samples) {
    return this.forEachFrame(samples, (l, r) => {
      this.left += (l - this.left) / this.smoothing;
      this.right += (r - this.right) / this.smoothing;
      return [this.left, this.right];
    });
  }
}
