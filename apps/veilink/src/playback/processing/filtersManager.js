import ChannelMix from '../filters/channelMix.js';
import Chorus from '../filters/chorus.js';
import Compressor from '../filters/compressor.js';
import Distortion from '../filters/distortion.js';
import Echo from '../filters/echo.js';
import Equalizer from '../filters/equalizer.js';
import Flanger from '../filters/flanger.js';
import HighPass from '../filters/highPass.js';
import Karaoke from '../filters/karaoke.js';
import LowPass from '../filters/lowPass.js';
import Phaser from '../filters/phaser.js';
import Reverb from '../filters/reverb.js';
import Rotation from '../filters/rotation.js';
import Spatial from '../filters/spatial.js';
import Tesseract from '../filters/tesseract.js';
import Timescale from '../filters/timescale.js';
import Tremolo from '../filters/tremolo.js';
import Vibrato from '../filters/vibrato.js';
import Volume from '../filters/volume.js';

export const FILTER_CLASSES = {
  equalizer: Equalizer,
  karaoke: Karaoke,
  timescale: Timescale,
  tremolo: Tremolo,
  vibrato: Vibrato,
  rotation: Rotation,
  distortion: Distortion,
  channelMix: ChannelMix,
  lowPass: LowPass,
  highPass: HighPass,
  echo: Echo,
  chorus: Chorus,
  flanger: Flanger,
  phaser: Phaser,
  compressor: Compressor,
  reverb: Reverb,
  spatial: Spatial,
  tesseract: Tesseract,
  volume: Volume,
};

const CANONICAL = Object.fromEntries(Object.keys(FILTER_CLASSES).map((key) => [key.toLowerCase(), key]));

export function canonicalFilterKey(key) {
  return CANONICAL[String(key).toLowerCase()] ?? null;
}

export function validateFilters(payload, enabled = {}) {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return { error: 'filters must be an object.' };
  const normalized = {};
  for (const [rawKey, value] of Object.entries(payload)) {
    if (rawKey === 'pluginFilters') continue;
    const key = canonicalFilterKey(rawKey);
    if (!key) return { error: `Unknown filter: ${rawKey}.` };
    if (enabled[key] === false) return { error: `The ${key} filter is disabled on this server.` };
    if (value === null || value === undefined) continue;
    if (key === 'volume' && (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 5)) return { error: 'volume must be a number between 0 and 5.' };
    if (key === 'equalizer' && !Array.isArray(value)) return { error: 'equalizer must be an array of bands.' };
    if (key !== 'volume' && key !== 'equalizer' && (typeof value !== 'object' || Array.isArray(value))) return { error: `${key} must be an object.` };
    normalized[key] = value;
  }
  return { filters: normalized };
}

export class FiltersManager {
  constructor() {
    this.instances = Object.fromEntries(Object.entries(FILTER_CLASSES).map(([key, Filter]) => [key, new Filter()]));
    this.state = {};
    this.active = [];
  }

  update(filters) {
    this.state = { ...filters };
    for (const [key, instance] of Object.entries(this.instances)) instance.update(this.state[key] ?? null);
    this.active = Object.keys(FILTER_CLASSES).map((key) => this.instances[key]).filter((instance) => instance.isActive());
  }

  get isActive() {
    return this.active.length > 0;
  }

  get tempoFactor() {
    const timescale = this.instances.timescale;
    return timescale.isActive() ? timescale.speed * timescale.rate : 1;
  }

  process(samples) {
    let out = samples;
    for (const filter of this.active) out = filter.process(out);
    return out;
  }

  toJSON() {
    return { ...this.state, pluginFilters: {} };
  }
}
