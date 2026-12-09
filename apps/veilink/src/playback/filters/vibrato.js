import { SAMPLE_RATE } from '../../constants.js';
import { clampNumber } from '../processing/pcm.js';
import { BaseFilter } from './BaseFilter.js';
import { DelayLine } from './dsp/delayLine.js';
import { Lfo } from './dsp/lfo.js';

const WIDTH = 0.003 * SAMPLE_RATE;

export default class Vibrato extends BaseFilter {
  constructor() {
    super();
    this.depth = 0;
    this.lfo = new Lfo();
    this.left = new DelayLine(WIDTH * 2 + 4);
    this.right = new DelayLine(WIDTH * 2 + 4);
  }

  update(settings) {
    this.lfo.frequency = clampNumber(settings?.frequency, 0.01, 14, 2);
    this.depth = settings ? clampNumber(settings.depth, 0, 1, 0.5) : 0;
  }

  isActive() {
    return this.depth > 0;
  }

  process(samples) {
    return this.forEachFrame(samples, (l, r) => {
      const delay = 1 + WIDTH * this.depth * (1 + this.lfo.next());
      this.left.write(l);
      this.right.write(r);
      return [this.left.read(delay), this.right.read(delay)];
    });
  }
}
