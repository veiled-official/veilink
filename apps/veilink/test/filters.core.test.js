import test from 'node:test';
import assert from 'node:assert/strict';
import { FiltersManager, validateFilters } from '../src/playback/processing/filtersManager.js';
import { channel, mix, rms, runInBlocks, stereoSine, tail, toneLevel, zeroCrossingFrequency } from './helpers/signal.js';
import './helpers/quiet.js';

function apply(filters, input) {
  const manager = new FiltersManager();
  manager.update(filters);
  return runInBlocks(manager, input.slice());
}

test('volume filter scales amplitude', () => {
  const input = stereoSine(440, 0.2);
  const out = apply({ volume: 0.5 }, input);
  assert.ok(Math.abs(rms(out) / rms(input) - 0.5) < 0.001);
});

test('equalizer boosts the chosen band and leaves a distant band alone', () => {
  const low = stereoSine(100, 1, { left: 0.1, right: 0.1 });
  const high = stereoSine(10000, 1, { left: 0.1, right: 0.1 });
  const out = apply({ equalizer: [{ band: 3, gain: 0.5 }] }, mix(low, high));
  const left = tail(channel(out, 0));
  assert.ok(toneLevel(left, 100) > 0.25, `100 Hz level ${toneLevel(left, 100)}`);
  assert.ok(Math.abs(toneLevel(left, 10000) - 0.1) < 0.01);
});

test('equalizer gain -0.25 strongly cuts the band', () => {
  const out = apply({ equalizer: [{ band: 8, gain: -0.25 }] }, stereoSine(1000, 1, { left: 0.3, right: 0.3 }));
  assert.ok(toneLevel(tail(channel(out, 0)), 1000) < 0.03);
});

test('karaoke removes a centre-panned tone outside the filter band', () => {
  const out = apply({ karaoke: { level: 1, monoLevel: 1, filterBand: 220, filterWidth: 100 } }, stereoSine(3000, 0.5));
  assert.ok(rms(tail(channel(out, 0))) < 0.02, `left rms ${rms(tail(channel(out, 0)))}`);
});

test('karaoke keeps a side-panned tone', () => {
  const out = apply({ karaoke: { level: 1, monoLevel: 0 } }, stereoSine(3000, 0.5, { left: 0.5, right: 0 }));
  assert.ok(rms(tail(channel(out, 0))) > 0.3);
});

test('tremolo modulates the envelope', () => {
  const out = channel(apply({ tremolo: { frequency: 4, depth: 1 } }, stereoSine(1000, 1)), 0);
  const windows = [];
  for (let i = 0; i < out.length; i += 480) windows.push(rms(out.subarray(i, i + 480)));
  assert.ok(Math.max(...windows) > 0.3);
  assert.ok(Math.min(...windows) < 0.05);
});

test('vibrato changes the instantaneous frequency but keeps the level', () => {
  const input = stereoSine(1000, 1);
  const out = channel(apply({ vibrato: { frequency: 5, depth: 1 } }, input), 0);
  const counts = [];
  for (let i = 4800; i + 2400 <= out.length; i += 2400) counts.push(zeroCrossingFrequency(out.subarray(i, i + 2400)));
  assert.ok(Math.max(...counts) - Math.min(...counts) > 40, `spread ${Math.max(...counts) - Math.min(...counts)}`);
  assert.ok(Math.abs(rms(tail(out)) - rms(channel(input, 0))) < 0.05);
});

test('rotation moves energy between channels over time', () => {
  const out = apply({ rotation: { rotationHz: 1 } }, stereoSine(500, 1));
  const left = channel(out, 0);
  const firstQuarter = rms(left.subarray(0, 12000));
  const thirdQuarter = rms(left.subarray(24000, 36000));
  assert.ok(Math.abs(firstQuarter - thirdQuarter) > 0.1, `${firstQuarter} vs ${thirdQuarter}`);
});

test('distortion adds harmonics', () => {
  const out = channel(apply({ distortion: { sinOffset: 0, sinScale: 6 } }, stereoSine(500, 0.5, { left: 0.9, right: 0.9 })), 0);
  assert.ok(toneLevel(out, 1500) > 0.05, `3rd harmonic ${toneLevel(out, 1500)}`);
});

test('channelMix swaps left and right', () => {
  const out = apply({ channelMix: { leftToLeft: 0, leftToRight: 1, rightToLeft: 1, rightToRight: 0 } }, stereoSine(440, 0.1, { left: 0.5, right: 0 }));
  assert.ok(rms(channel(out, 0)) < 1e-6);
  assert.ok(rms(channel(out, 1)) > 0.3);
});

test('lowPass cuts high frequencies more than low ones', () => {
  const input = mix(stereoSine(100, 1, { left: 0.2, right: 0.2 }), stereoSine(8000, 1, { left: 0.2, right: 0.2 }));
  const left = tail(channel(apply({ lowPass: { smoothing: 20 } }, input), 0));
  assert.ok(toneLevel(left, 100) > 0.18);
  assert.ok(toneLevel(left, 8000) < 0.02);
});

test('highPass cuts low frequencies more than high ones', () => {
  const input = mix(stereoSine(60, 1, { left: 0.2, right: 0.2 }), stereoSine(8000, 1, { left: 0.2, right: 0.2 }));
  const left = tail(channel(apply({ highPass: { smoothing: 20 } }, input), 0));
  assert.ok(toneLevel(left, 60) < 0.03, `60 Hz ${toneLevel(left, 60)}`);
  assert.ok(toneLevel(left, 8000) > 0.18);
});

test('validateFilters accepts NodeLink lower-case keys and rejects unknown ones', () => {
  assert.deepEqual(Object.keys(validateFilters({ lowpass: { smoothing: 2 }, highpass: { smoothing: 2 } }).filters), ['lowPass', 'highPass']);
  assert.match(validateFilters({ nope: {} }).error, /Unknown filter/);
  assert.match(validateFilters({ volume: 9 }).error, /volume/);
  assert.match(validateFilters({ echo: {} }, { echo: false }).error, /disabled/);
});

test('an empty filters object resets every filter', () => {
  const manager = new FiltersManager();
  manager.update({ volume: 0.2, tremolo: { depth: 1 } });
  assert.equal(manager.isActive, true);
  manager.update({});
  assert.equal(manager.isActive, false);
});
