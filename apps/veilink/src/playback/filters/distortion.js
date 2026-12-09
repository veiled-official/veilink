import { BaseFilter } from './BaseFilter.js';

const num = (value, fallback) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);

export default class Distortion extends BaseFilter {
  constructor() {
    super();
    this.enabled = false;
  }

  update(settings) {
    this.enabled = Boolean(settings && typeof settings === 'object' && Object.keys(settings).length > 0);
    if (!this.enabled) return;
    const has = (a, b) => settings[a] !== undefined || settings[b] !== undefined;
    this.parts = [];
    if (has('sinOffset', 'sinScale')) this.parts.push([Math.sin, num(settings.sinOffset, 0), num(settings.sinScale, 1)]);
    if (has('cosOffset', 'cosScale')) this.parts.push([Math.cos, num(settings.cosOffset, 0), num(settings.cosScale, 1)]);
    if (has('tanOffset', 'tanScale')) this.parts.push([Math.tan, num(settings.tanOffset, 0), num(settings.tanScale, 1)]);
    this.offset = num(settings.offset, 0);
    this.scale = num(settings.scale, 1);
  }

  isActive() {
    return this.enabled;
  }

  shape(x) {
    if (this.parts.length === 0) return this.offset + this.scale * x;
    let y = 1;
    for (const [fn, offset, scale] of this.parts) y *= offset + fn(x * scale);
    return this.offset + this.scale * y;
  }

  process(samples) {
    for (let i = 0; i < samples.length; i += 1) samples[i] = Math.max(-1, Math.min(1, this.shape(samples[i])));
    return samples;
  }
}
