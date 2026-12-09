export class StereoFifo {
  constructor(capacityFrames = 8192) {
    this.data = new Float32Array(capacityFrames * 2);
    this.frames = 0;
  }

  push(samples) {
    const needed = (this.frames * 2) + samples.length;
    if (needed > this.data.length) {
      const next = new Float32Array(Math.max(needed, this.data.length * 2));
      next.set(this.data.subarray(0, this.frames * 2));
      this.data = next;
    }
    this.data.set(samples, this.frames * 2);
    this.frames += samples.length / 2;
  }

  drop(frames) {
    const count = Math.min(this.frames, frames);
    this.data.copyWithin(0, count * 2, this.frames * 2);
    this.frames -= count;
  }

  sample(frame, channel) {
    return this.data[frame * 2 + channel];
  }

  shift(frames) {
    const count = Math.min(this.frames, frames);
    const out = this.data.slice(0, count * 2);
    this.drop(count);
    return out;
  }
}
