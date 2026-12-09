import { clampNumber } from '../processing/pcm.js';
import { BaseFilter } from './BaseFilter.js';
import { Lfo } from './dsp/lfo.js';

export default class Rotation extends BaseFilter {
  constructor() {
    super();
    this.lfo = new Lfo();
  }

  update(settings) {
    this.lfo.frequency = clampNumber(settings?.rotationHz, 0, 20, 0);
  }

  isActive() {
    return this.lfo.frequency > 0;
  }

  process(samples) {
    return this.forEachFrame(samples, (l, r) => {
      const pan = this.lfo.next();
      return [l * ((1 - pan) / 2), r * ((1 + pan) / 2)];
    });
  }
}
