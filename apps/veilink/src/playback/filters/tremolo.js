import { clampNumber } from '../processing/pcm.js';
import { BaseFilter } from './BaseFilter.js';
import { Lfo } from './dsp/lfo.js';

export default class Tremolo extends BaseFilter {
  constructor() {
    super();
    this.depth = 0;
    this.lfo = new Lfo();
  }

  update(settings) {
    this.lfo.frequency = clampNumber(settings?.frequency, 0.01, 100, 2);
    this.depth = settings ? clampNumber(settings.depth, 0, 1, 0.5) : 0;
  }

  isActive() {
    return this.depth > 0;
  }

  process(samples) {
    return this.forEachFrame(samples, (l, r) => {
      const gain = 1 - this.depth * (0.5 * (1 + this.lfo.next()));
      return [l * gain, r * gain];
    });
  }
}
