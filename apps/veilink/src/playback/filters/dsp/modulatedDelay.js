import { SAMPLE_RATE } from '../../../constants.js';
import { clampNumber } from '../../processing/pcm.js';
import { BaseFilter } from '../BaseFilter.js';
import { DelayLine } from './delayLine.js';
import { Lfo } from './lfo.js';

export class ModulatedDelay extends BaseFilter {
  constructor({ defaultDelayMs, widthMs, maxMs }) {
    super();
    this.defaults = { defaultDelayMs, widthMs };
    this.mix = 0;
    this.lfoLeft = new Lfo();
    this.lfoRight = new Lfo(0, Math.PI / 2);
    this.left = new DelayLine((SAMPLE_RATE * maxMs) / 1000);
    this.right = new DelayLine((SAMPLE_RATE * maxMs) / 1000);
  }

  update(settings) {
    const rate = clampNumber(settings?.rate, 0.01, 20, 1.5);
    this.lfoLeft.frequency = rate;
    this.lfoRight.frequency = rate;
    this.depth = clampNumber(settings?.depth, 0, 1, 0.5);
    this.feedback = clampNumber(settings?.feedback, 0, 0.95, 0);
    this.center = (clampNumber(settings?.delay, 0.1, 50, this.defaults.defaultDelayMs) * SAMPLE_RATE) / 1000;
    this.width = (this.defaults.widthMs * SAMPLE_RATE) / 1000;
    this.mix = settings ? clampNumber(settings.mix, 0, 1, 0.5) : 0;
  }

  isActive() {
    return this.mix > 0;
  }

  process(samples) {
    return this.forEachFrame(samples, (l, r) => {
      const dl = this.left.read(this.center + this.lfoLeft.next() * this.width * this.depth);
      const dr = this.right.read(this.center + this.lfoRight.next() * this.width * this.depth);
      this.left.write(l + dl * this.feedback);
      this.right.write(r + dr * this.feedback);
      return [l * (1 - this.mix) + dl * this.mix, r * (1 - this.mix) + dr * this.mix];
    });
  }
}
