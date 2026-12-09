import { StereoFifo } from '../../processing/stereoFifo.js';

export class Resampler {
  constructor() {
    this.ratio = 1;
    this.fifo = new StereoFifo();
    this.position = 0;
  }

  process(samples) {
    this.fifo.push(samples);
    const out = [];
    while (Math.floor(this.position) + 1 < this.fifo.frames) {
      const base = Math.floor(this.position);
      const fraction = this.position - base;
      for (let channel = 0; channel < 2; channel += 1) {
        const a = this.fifo.sample(base, channel);
        const b = this.fifo.sample(base + 1, channel);
        out.push(a + (b - a) * fraction);
      }
      this.position += this.ratio;
    }
    const consumed = Math.min(Math.floor(this.position), this.fifo.frames);
    this.fifo.drop(consumed);
    this.position -= consumed;
    return Float32Array.from(out);
  }
}
