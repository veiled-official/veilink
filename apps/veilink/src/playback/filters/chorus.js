import { ModulatedDelay } from './dsp/modulatedDelay.js';

export default class Chorus extends ModulatedDelay {
  constructor() {
    super({ defaultDelayMs: 25, widthMs: 4, maxMs: 60 });
  }
}
