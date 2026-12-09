import { FRAME_MS } from '../constants.js';

export class Pacer {
  constructor(onTick, { now = () => performance.now(), schedule = setTimeout, cancel = clearTimeout, frameMs = FRAME_MS, maxLagFrames = 5 } = {}) {
    this.maxLagFrames = maxLagFrames;
    this.onTick = onTick;
    this.now = now;
    this.schedule = schedule;
    this.cancel = cancel;
    this.frameMs = frameMs;
    this.timer = null;
    this.running = false;
    this.frameIndex = 0;
    this.clockStart = 0;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.frameIndex = 0;
    this.clockStart = this.now();
    this.tick();
  }

  tick() {
    if (!this.running) return;
    const result = this.onTick();
    if (result === 'end') {
      this.stop();
      return;
    }
    if (result === 'underrun') this.clockStart = this.now() + this.frameMs - this.frameIndex * this.frameMs;
    else this.frameIndex += 1;
    if (this.now() - (this.clockStart + this.frameIndex * this.frameMs) > this.frameMs * this.maxLagFrames) this.clockStart = this.now() - this.frameIndex * this.frameMs;
    const nextAt = this.clockStart + this.frameIndex * this.frameMs;
    this.timer = this.schedule(() => this.tick(), Math.max(0, nextAt - this.now()));
  }

  pause() {
    if (!this.running) return;
    this.running = false;
    this.cancel(this.timer);
    this.timer = null;
  }

  resume() {
    if (this.running) return;
    this.running = true;
    this.clockStart = this.now() - this.frameIndex * this.frameMs;
    this.tick();
  }

  stop() {
    this.running = false;
    this.cancel(this.timer);
    this.timer = null;
  }
}
