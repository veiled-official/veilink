export class DelayLine {
  constructor(maxSamples) {
    this.buffer = new Float32Array(Math.max(2, Math.ceil(maxSamples) + 2));
    this.index = 0;
  }

  write(value) {
    this.buffer[this.index] = value;
    this.index = (this.index + 1) % this.buffer.length;
  }

  read(delaySamples) {
    const length = this.buffer.length;
    const delay = Math.max(1, Math.min(length - 2, delaySamples));
    const position = this.index - delay;
    const base = Math.floor(position);
    const fraction = position - base;
    const a = this.buffer[((base % length) + length) % length];
    const b = this.buffer[(((base + 1) % length) + length) % length];
    return a + (b - a) * fraction;
  }
}
