import { clampNumber } from '../processing/pcm.js';
import { BaseFilter } from './BaseFilter.js';
import { Lfo } from './dsp/lfo.js';

export default class Tesseract extends BaseFilter {
  constructor() {
    super();
    this.lfo = new Lfo();
    this.cosLfo = new Lfo(0, Math.PI / 2);
  }

  update(settings) {
    const hz = clampNumber(settings?.rotationHz, 0, 20, 0);
    this.lfo.frequency = hz;
    this.cosLfo.frequency = hz;
  }

  isActive() {
    return this.lfo.frequency > 0;
  }

  process(samples) {
    return this.forEachFrame(samples, (l, r) => {
      const sin = this.lfo.next();
      const cos = this.cosLfo.next();
      return [l * cos - r * sin, l * sin + r * cos];
    });
  }
}
