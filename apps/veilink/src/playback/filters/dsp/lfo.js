import { SAMPLE_RATE } from '../../../constants.js';

export class Lfo {
  constructor(frequency = 0, phase = 0) {
    this.frequency = frequency;
    this.phase = phase;
  }

  next() {
    const value = Math.sin(this.phase);
    this.phase += (2 * Math.PI * this.frequency) / SAMPLE_RATE;
    if (this.phase > 2 * Math.PI) this.phase -= 2 * Math.PI;
    return value;
  }
}
