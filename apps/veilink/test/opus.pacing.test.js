import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { FRAME_BYTES } from '../src/constants.js';
import { AudioPipeline } from '../src/playback/audioPipeline.js';
import { OpusEncoder } from '../src/playback/opus/opusEncoder.js';
import { Pacer } from '../src/playback/pacer.js';
import { FiltersManager } from '../src/playback/processing/filtersManager.js';
import { floatToS16le, s16leToFloat } from '../src/playback/processing/pcm.js';
import { RtpPacketizer } from '../src/voice/rtpPacketizer.js';
import { rms, stereoSine } from './helpers/signal.js';
import './helpers/quiet.js';

function fakeClock() {
  let now = 0;
  const timers = [];
  return {
    now: () => now,
    schedule: (fn, delay) => {
      const timer = { at: now + delay, fn };
      timers.push(timer);
      return timer;
    },
    cancel: (timer) => {
      const index = timers.indexOf(timer);
      if (index >= 0) timers.splice(index, 1);
    },
    advanceTo(target, jitter = () => 0) {
      while (timers.length) {
        timers.sort((a, b) => a.at - b.at);
        if (timers[0].at > target) break;
        const timer = timers.shift();
        now = Math.max(now, timer.at + jitter());
        timer.fn();
      }
      now = Math.max(now, target);
    },
  };
}

test('pacer emits one frame per 20 ms on a fake clock', () => {
  const clock = fakeClock();
  const ticks = [];
  const pacer = new Pacer(() => { ticks.push(clock.now()); return 'ok'; }, clock);
  pacer.start();
  clock.advanceTo(1000);
  assert.equal(ticks.length, 51);
  ticks.forEach((at, index) => assert.equal(at, index * 20));
});

test('pacer does not accumulate drift when timers fire late', () => {
  const clock = fakeClock();
  let frames = 0;
  const pacer = new Pacer(() => { frames += 1; return 'ok'; }, clock);
  pacer.start();
  clock.advanceTo(10_000, () => 7);
  assert.ok(Math.abs(frames - 501) <= 1, `frames ${frames}`);
});

test('pacer re-anchors after an underrun instead of bursting', () => {
  const clock = fakeClock();
  const sentAt = [];
  let starving = false;
  const pacer = new Pacer(() => {
    if (starving) return 'underrun';
    sentAt.push(clock.now());
    return 'ok';
  }, clock);
  pacer.start();
  clock.advanceTo(100);
  starving = true;
  clock.advanceTo(500);
  starving = false;
  const before = sentAt.length;
  clock.advanceTo(600);
  const after = sentAt.slice(before);
  assert.ok(after.length <= 6, `burst of ${after.length} frames`);
  for (let i = 1; i < after.length; i += 1) assert.equal(after[i] - after[i - 1], 20);
});

test('pacer pause stops frames and resume continues without a burst', () => {
  const clock = fakeClock();
  let frames = 0;
  const pacer = new Pacer(() => { frames += 1; return 'ok'; }, clock);
  pacer.start();
  clock.advanceTo(200);
  pacer.pause();
  const paused = frames;
  clock.advanceTo(2000);
  assert.equal(frames, paused);
  pacer.resume();
  clock.advanceTo(2100);
  assert.ok(frames - paused <= 6, `resumed with ${frames - paused} frames`);
});

test('pacer stops when the source ends', () => {
  const clock = fakeClock();
  let count = 0;
  const pacer = new Pacer(() => (++count > 3 ? 'end' : 'ok'), clock);
  pacer.start();
  clock.advanceTo(1000);
  assert.equal(count, 4);
  assert.equal(pacer.running, false);
});

test('pacer keeps 20 ms on real timers', async () => {
  const times = [];
  await new Promise((resolve) => {
    const pacer = new Pacer(() => {
      times.push(performance.now());
      return times.length >= 100 ? 'end' : 'ok';
    });
    pacer.start();
    const check = setInterval(() => {
      if (!pacer.running) {
        clearInterval(check);
        resolve();
      }
    }, 50);
  });
  const total = times.at(-1) - times[0];
  const average = total / (times.length - 1);
  assert.ok(Math.abs(average - 20) < 1, `average interval ${average.toFixed(3)} ms`);
  assert.ok(Math.abs(total - 99 * 20) < 25, `total ${total.toFixed(1)} ms for 99 intervals`);
});

test('RTP packets advance sequence by 1 and timestamp by 960, with wraparound', () => {
  const rtp = new RtpPacketizer({ ssrc: 1234, sequenceNumber: 0xfffe, timestamp: 0xffffffff - 959 });
  const a = rtp.packetize(Buffer.from([1]));
  const b = rtp.packetize(Buffer.from([2]));
  const c = rtp.packetize(Buffer.from([3]));
  assert.deepEqual([a.header.sequenceNumber, b.header.sequenceNumber, c.header.sequenceNumber], [0xfffe, 0xffff, 0]);
  assert.deepEqual([a.header.timestamp, b.header.timestamp, c.header.timestamp], [0xffffffff - 959, 0, 960]);
  assert.equal(a.header.payloadType, 111);
  assert.equal(c.header.ssrc, 1234);
});

function fakeSpawn(pcm) {
  return () => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => child.stdout.destroy();
    setImmediate(() => child.stdout.end(pcm));
    return child;
  };
}

async function decodedRms(volume, filters = {}) {
  const pcm = floatToS16le(stereoSine(440, 0.5, { left: 0.4, right: 0.4 }));
  const manager = new FiltersManager();
  manager.update(filters);
  const pipeline = new AudioPipeline({
    streamInput: { input: 'x', isFile: true },
    filters: manager,
    getVolume: () => volume,
    playback: { startBufferFrames: 2, maxBufferFrames: 1000, resumeBufferFrames: 500, opusBitrate: 128000 },
    spawn: fakeSpawn(pcm),
  });
  await new Promise((resolve) => { pipeline.on('ready', resolve); pipeline.start(); });
  await new Promise((resolve) => setTimeout(resolve, 20));
  const decoder = new OpusEncoder();
  const decoded = [];
  let packet;
  let count = 0;
  while ((packet = pipeline.nextPacket()) !== 'end') {
    assert.ok(Buffer.isBuffer(packet), `packet ${count} is ${packet}`);
    count += 1;
    decoded.push(decoder.decode(packet));
  }
  pipeline.close();
  decoder.close();
  assert.equal(count, Math.ceil(pcm.length / FRAME_BYTES));
  const samples = s16leToFloat(Buffer.concat(decoded.slice(5)));
  return { level: rms(samples), count, position: pipeline.positionMs };
}

test('pipeline encodes 20 ms Opus packets that decode back to the source level', async () => {
  const { level, count, position } = await decodedRms(100);
  assert.equal(count, 25);
  assert.equal(position, 500);
  assert.ok(Math.abs(level - 0.4 / Math.SQRT2) < 0.03, `decoded rms ${level}`);
});

test('player volume changes the decoded Opus level', async () => {
  const full = await decodedRms(100);
  const half = await decodedRms(50);
  assert.ok(Math.abs(half.level / full.level - 0.5) < 0.05, `ratio ${half.level / full.level}`);
});

test('filters run before the Opus encoder', async () => {
  const full = await decodedRms(100);
  const filtered = await decodedRms(100, { volume: 0.25 });
  assert.ok(Math.abs(filtered.level / full.level - 0.25) < 0.05, `ratio ${filtered.level / full.level}`);
});

test('pacer limits the catch-up burst after a long timer delay', () => {
  const clock = fakeClock();
  const sentAt = [];
  const pacer = new Pacer(() => { sentAt.push(clock.now()); return 'ok'; }, clock);
  pacer.start();
  clock.advanceTo(100);
  let first = true;
  clock.advanceTo(1200, () => {
    if (!first) return 0;
    first = false;
    return 1000;
  });
  const late = sentAt.filter((at) => at === sentAt.find((value) => value > 1000));
  assert.ok(late.length <= 6, `${late.length} frames at the same time`);
});
