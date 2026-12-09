import { ModulatedDelay } from './dsp/modulatedDelay.js';

export default class Flanger extends ModulatedDelay {
  constructor() {
    super({ defaultDelayMs: 5, widthMs: 5, maxMs: 60 });
  }
}
