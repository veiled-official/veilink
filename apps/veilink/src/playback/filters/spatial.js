import { SAMPLE_RATE } from '../../constants.js';
import { clampNumber } from '../processing/pcm.js';
import { BaseFilter } from './BaseFilter.js';
import { DelayLine } from './dsp/delayLine.js';
import { Lfo } from './dsp/lfo.js';

const MS = SAMPLE_RATE / 1000;

export default class Spatial extends BaseFilter {
  constructor() {
    super();
    this.depth = 0;
    this.lfo = new Lfo();
    this.left = new DelayLine(10 * MS);
    this.right = new DelayLine(10 * MS);
  }

  update(settings) {
    this.depth = settings ? clampNumber(settings.depth, 0, 1, 0.5) : 0;
    this.lfo.frequency = clampNumber(settings?.rate, 0, 10, 0.25);
  }

  isActive() {
    return this.depth > 0;
  }

  process(samples) {
    return this.forEachFrame(samples, (l, r) => {
      const swing = this.lfo.next() * 2 * MS;
      this.left.write(l);
      this.right.write(r);
      const crossL = this.right.read(5 * MS + swing);
      const crossR = this.left.read(5 * MS - swing);
      return [l - crossL * this.depth * 0.5, r - crossR * this.depth * 0.5];
    });
  }
}
