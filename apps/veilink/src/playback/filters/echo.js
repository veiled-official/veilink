import { SAMPLE_RATE } from '../../constants.js';
import { clampNumber } from '../processing/pcm.js';
import { BaseFilter } from './BaseFilter.js';
import { DelayLine } from './dsp/delayLine.js';

const MAX_DELAY_MS = 5000;

export default class Echo extends BaseFilter {
  constructor() {
    super();
    this.mix = 0;
    this.left = new DelayLine((SAMPLE_RATE * MAX_DELAY_MS) / 1000);
    this.right = new DelayLine((SAMPLE_RATE * MAX_DELAY_MS) / 1000);
  }

  update(settings) {
    this.delay = (clampNumber(settings?.delay, 1, MAX_DELAY_MS, 300) * SAMPLE_RATE) / 1000;
    this.feedback = clampNumber(settings?.feedback, 0, 0.95, 0.4);
    this.mix = settings ? clampNumber(settings.mix, 0, 1, 0.5) : 0;
  }

  isActive() {
    return this.mix > 0;
  }

  process(samples) {
    return this.forEachFrame(samples, (l, r) => {
      const dl = this.left.read(this.delay);
      const dr = this.right.read(this.delay);
      this.left.write(l + dl * this.feedback);
      this.right.write(r + dr * this.feedback);
      return [l * (1 - this.mix) + dl * this.mix, r * (1 - this.mix) + dr * this.mix];
    });
  }
}
