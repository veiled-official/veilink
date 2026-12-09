export class BaseFilter {
  update() {}

  isActive() {
    return false;
  }

  process(samples) {
    return samples;
  }

  forEachFrame(samples, fn) {
    for (let i = 0; i + 1 < samples.length; i += 2) {
      const [left, right] = fn(samples[i], samples[i + 1]);
      samples[i] = left;
      samples[i + 1] = right;
    }
    return samples;
  }
}
