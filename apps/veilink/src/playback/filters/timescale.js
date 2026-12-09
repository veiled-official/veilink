import { clampNumber } from '../processing/pcm.js';
import { BaseFilter } from './BaseFilter.js';
import { Resampler } from './timescale/resampler.js';
import { TimeStretch } from './timescale/timeStretch.js';

export default class Timescale extends BaseFilter {
  constructor() {
    super();
    this.speed = 1;
    this.pitch = 1;
    this.rate = 1;
    this.resampler = new Resampler();
    this.stretch = new TimeStretch();
  }

  update(settings) {
    this.speed = clampNumber(settings?.speed, 0.1, 5, 1);
    this.pitch = clampNumber(settings?.pitch, 0.1, 5, 1);
    this.rate = clampNumber(settings?.rate, 0.1, 5, 1);
    const pitchFactor = this.pitch * this.rate;
    const tempoFactor = this.speed * this.rate;
    this.resampler.ratio = pitchFactor;
    this.stretch.tempo = tempoFactor / pitchFactor;
  }

  isActive() {
    return this.speed !== 1 || this.pitch !== 1 || this.rate !== 1;
  }

  process(samples) {
    let out = samples;
    if (this.resampler.ratio !== 1) out = this.resampler.process(out);
    if (this.stretch.tempo !== 1) out = this.stretch.process(out);
    return out;
  }
}
