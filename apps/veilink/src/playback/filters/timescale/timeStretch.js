import { StereoFifo } from '../../processing/stereoFifo.js';

const WINDOW = 1024;
const HOP = WINDOW / 2;
const TOLERANCE = 256;
const STRIDE = 4;
const HANN = Float32Array.from({ length: WINDOW }, (_, n) => 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / WINDOW));

export class TimeStretch {
  constructor() {
    this.tempo = 1;
    this.fifo = new StereoFifo();
    this.analysis = TOLERANCE;
    this.natural = null;
    this.accumulator = new Float32Array(WINDOW * 2);
  }

  mono(frame) {
    return this.fifo.sample(frame, 0) + this.fifo.sample(frame, 1);
  }

  bestStart(nominal) {
    if (this.natural === null) return nominal;
    let best = nominal;
    let bestScore = -Infinity;
    const low = Math.max(0, nominal - TOLERANCE);
    const high = nominal + TOLERANCE;
    for (let start = low; start <= high; start += 1) {
      let score = 0;
      for (let n = 0; n < HOP; n += STRIDE) score += this.mono(start + n) * this.mono(this.natural + n);
      if (score > bestScore) {
        bestScore = score;
        best = start;
      }
    }
    return best;
  }

  process(samples) {
    this.fifo.push(samples);
    const out = [];
    while (Math.floor(this.analysis) + TOLERANCE + WINDOW <= this.fifo.frames) {
      const start = this.bestStart(Math.floor(this.analysis));
      for (let n = 0; n < WINDOW; n += 1) {
        const w = HANN[n];
        this.accumulator[n * 2] += this.fifo.sample(start + n, 0) * w;
        this.accumulator[n * 2 + 1] += this.fifo.sample(start + n, 1) * w;
      }
      for (let i = 0; i < HOP * 2; i += 1) out.push(this.accumulator[i]);
      this.accumulator.copyWithin(0, HOP * 2);
      this.accumulator.fill(0, (WINDOW - HOP) * 2);
      this.natural = start + HOP;
      this.analysis += HOP * this.tempo;
      const drop = Math.max(0, Math.min(Math.floor(this.analysis) - TOLERANCE, this.natural));
      this.fifo.drop(drop);
      this.analysis -= drop;
      this.natural -= drop;
    }
    return Float32Array.from(out);
  }
}
