export const RATE = 48000;

export function stereoSine(frequency, seconds, { left = 0.5, right = 0.5 } = {}) {
  const frames = Math.round(RATE * seconds);
  const out = new Float32Array(frames * 2);
  for (let i = 0; i < frames; i += 1) {
    const v = Math.sin((2 * Math.PI * frequency * i) / RATE);
    out[i * 2] = v * left;
    out[i * 2 + 1] = v * right;
  }
  return out;
}

export function mix(a, b) {
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i += 1) out[i] = a[i] + b[i];
  return out;
}

export function channel(samples, index) {
  const out = new Float32Array(samples.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = samples[i * 2 + index];
  return out;
}

export function rms(values) {
  let sum = 0;
  for (const v of values) sum += v * v;
  return Math.sqrt(sum / Math.max(1, values.length));
}

export function toneLevel(values, frequency) {
  const k = (2 * Math.PI * frequency) / RATE;
  let re = 0;
  let im = 0;
  for (let i = 0; i < values.length; i += 1) {
    re += values[i] * Math.cos(k * i);
    im -= values[i] * Math.sin(k * i);
  }
  return (2 * Math.sqrt(re * re + im * im)) / values.length;
}

export function tail(values, fraction = 0.5) {
  return values.subarray(Math.floor(values.length * (1 - fraction)));
}

export function runInBlocks(filter, samples, blockFrames = 960) {
  const parts = [];
  let total = 0;
  for (let i = 0; i < samples.length; i += blockFrames * 2) {
    const out = filter.process(samples.slice(i, i + blockFrames * 2));
    parts.push(out);
    total += out.length;
  }
  const joined = new Float32Array(total);
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
  }
  return joined;
}

export function zeroCrossingFrequency(values) {
  let crossings = 0;
  for (let i = 1; i < values.length; i += 1) if ((values[i - 1] < 0) !== (values[i] < 0)) crossings += 1;
  return (crossings / 2) / (values.length / RATE);
}
