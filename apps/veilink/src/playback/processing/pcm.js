export function s16leToFloat(buffer) {
  const count = Math.floor(buffer.length / 2);
  const out = new Float32Array(count);
  for (let i = 0; i < count; i += 1) out[i] = buffer.readInt16LE(i * 2) / 32768;
  return out;
}

export function floatToS16le(samples) {
  const out = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i += 1) {
    const value = Math.max(-1, Math.min(1, samples[i]));
    out.writeInt16LE(Math.round(value < 0 ? value * 32768 : value * 32767), i * 2);
  }
  return out;
}

export function clampNumber(value, min, max, fallback) {
  const number = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.max(min, Math.min(max, number));
}
