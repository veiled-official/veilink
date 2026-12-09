import test from 'node:test';
import assert from 'node:assert/strict';
import { FiltersManager } from '../src/playback/processing/filtersManager.js';
import { RATE, channel, rms, runInBlocks, stereoSine, tail, toneLevel, zeroCrossingFrequency } from './helpers/signal.js';
import './helpers/quiet.js';

function apply(filters, input) {
  const manager = new FiltersManager();
  manager.update(filters);
  return runInBlocks(manager, input.slice());
}

function impulse(seconds) {
  const out = new Float32Array(Math.round(RATE * seconds) * 2);
  out[0] = 1;
  out[1] = 1;
  return out;
}

test('timescale speed 2 halves the length and keeps the pitch', () => {
  const input = stereoSine(440, 2);
  const out = apply({ timescale: { speed: 2 } }, input);
  const ratio = out.length / input.length;
  assert.ok(Math.abs(ratio - 0.5) < 0.03, `length ratio ${ratio}`);
  const pitch = zeroCrossingFrequency(channel(out, 0).subarray(4000, 40000));
  assert.ok(Math.abs(pitch - 440) < 15, `pitch ${pitch}`);
});

test('timescale pitch 2 doubles the pitch and keeps the length', () => {
  const input = stereoSine(440, 2);
  const out = apply({ timescale: { pitch: 2 } }, input);
  const ratio = out.length / input.length;
  assert.ok(Math.abs(ratio - 1) < 0.05, `length ratio ${ratio}`);
  const pitch = zeroCrossingFrequency(channel(out, 0).subarray(4000, 60000));
  assert.ok(Math.abs(pitch - 880) < 25, `pitch ${pitch}`);
});

test('timescale rate 1.5 changes pitch and length together', () => {
  const input = stereoSine(400, 2);
  const out = apply({ timescale: { rate: 1.5 } }, input);
  assert.ok(Math.abs(out.length / input.length - 1 / 1.5) < 0.03);
  const pitch = zeroCrossingFrequency(channel(out, 0).subarray(2000, 40000));
  assert.ok(Math.abs(pitch - 600) < 15, `pitch ${pitch}`);
});

test('echo repeats an impulse after the delay', () => {
  const out = channel(apply({ echo: { delay: 100, feedback: 0, mix: 0.5 } }, impulse(0.3)), 0);
  const at = Math.round(RATE * 0.1);
  assert.ok(Math.abs(out[at] - 0.5) < 0.05, `echo sample ${out[at]}`);
  assert.ok(Math.abs(out[at + 200]) < 1e-6);
});

for (const name of ['chorus', 'flanger']) {
  test(`${name} mixes in a modulated delayed copy`, () => {
    const input = stereoSine(1000, 1);
    const out = channel(apply({ [name]: { rate: 2, depth: 1, mix: 0.5 } }, input), 0);
    const windows = [];
    for (let i = 4800; i + 960 <= out.length; i += 960) windows.push(rms(out.subarray(i, i + 960)));
    assert.ok(Math.max(...windows) - Math.min(...windows) > 0.05, `${name} spread ${Math.max(...windows) - Math.min(...windows)}`);
  });
}

test('phaser changes the level of a steady tone over time', () => {
  const out = channel(apply({ phaser: { rate: 1, depth: 1, mix: 0.5, feedback: 0 } }, stereoSine(800, 2)), 0);
  const windows = [];
  for (let i = 4800; i + 2400 <= out.length; i += 2400) windows.push(rms(out.subarray(i, i + 2400)));
  assert.ok(Math.max(...windows) - Math.min(...windows) > 0.05);
});

test('compressor reduces a loud signal and leaves a quiet one', () => {
  const loud = apply({ compressor: { threshold: -20, ratio: 10 } }, stereoSine(500, 1, { left: 0.9, right: 0.9 }));
  const quiet = apply({ compressor: { threshold: -20, ratio: 10 } }, stereoSine(500, 1, { left: 0.05, right: 0.05 }));
  assert.ok(rms(tail(channel(loud, 0))) < 0.3, `loud rms ${rms(tail(channel(loud, 0)))}`);
  assert.ok(Math.abs(rms(tail(channel(quiet, 0))) - 0.05 / Math.SQRT2) < 0.005);
});

test('reverb leaves a tail after an impulse', () => {
  const out = channel(apply({ reverb: { roomSize: 0.8, mix: 1, dryLevel: 0, wetLevel: 1 } }, impulse(1)), 0);
  assert.ok(rms(out.subarray(Math.round(RATE * 0.2), Math.round(RATE * 0.5))) > 0.001);
});

test('spatial makes the channels differ for a mono input', () => {
  const out = apply({ spatial: { depth: 1, rate: 0.5 } }, stereoSine(700, 0.5));
  const diff = new Float32Array(out.length / 2);
  for (let i = 0; i < diff.length; i += 1) diff[i] = out[i * 2] - out[i * 2 + 1];
  assert.ok(rms(tail(diff)) > 0.05);
});

test('tesseract rotates the stereo field', () => {
  const out = apply({ tesseract: { rotationHz: 0.5 } }, stereoSine(300, 1, { left: 0.5, right: 0 }));
  const right = channel(out, 1);
  assert.ok(rms(right.subarray(18000, 30000)) > 0.25, `right rms ${rms(right.subarray(18000, 30000))}`);
  assert.ok(toneLevel(channel(out, 0).subarray(0, 2400), 300) > 0.4);
});
