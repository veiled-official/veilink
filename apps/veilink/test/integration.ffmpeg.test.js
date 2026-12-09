import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultConfig } from '../src/bootstrap/config.js';
import { SourceManager } from '../src/managers/sourceManager.js';
import { AudioPipeline } from '../src/playback/audioPipeline.js';
import { OpusEncoder } from '../src/playback/opus/opusEncoder.js';
import { FiltersManager } from '../src/playback/processing/filtersManager.js';
import { s16leToFloat } from '../src/playback/processing/pcm.js';
import { channel, rms, toneLevel } from './helpers/signal.js';
import './helpers/quiet.js';

let hasFfmpeg = true;
try {
  execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  execFileSync('ffprobe', ['-version'], { stdio: 'ignore' });
} catch {
  hasFfmpeg = false;
}

async function makeTone(seconds) {
  const dir = await mkdtemp(join(tmpdir(), 'veilink-ff-'));
  const file = join(dir, 'tone.flac');
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=frequency=1000:sample_rate=48000:duration=${seconds}`, '-ac', '2', '-metadata', 'title=Tone', '-metadata', 'artist=Veilink', file]);
  return { dir, file };
}

async function drain(pipeline) {
  await new Promise((resolve, reject) => {
    pipeline.on('ready', resolve);
    pipeline.on('error', reject);
    pipeline.start();
  });
  const decoder = new OpusEncoder();
  const pcm = [];
  let packets = 0;
  for (let waited = 0; waited < 5000;) {
    const packet = pipeline.nextPacket();
    if (packet === 'end') break;
    if (packet === 'underrun') {
      await new Promise((resolve) => setTimeout(resolve, 5));
      waited += 5;
      continue;
    }
    packets += 1;
    pcm.push(decoder.decode(packet));
  }
  decoder.close();
  pipeline.close();
  return { packets, samples: s16leToFloat(Buffer.concat(pcm)), position: pipeline.positionMs };
}

test('local file plays through real ffmpeg into 20 ms Opus packets', { skip: !hasFfmpeg && 'ffmpeg not installed' }, async () => {
  const { dir, file } = await makeTone(1);
  const config = defaultConfig({ sources: { local: { enabled: true, basePath: dir } } });
  const sources = await new SourceManager({ config }).load();
  const result = await sources.loadTracks(file);
  assert.equal(result.loadType, 'track');
  assert.equal(result.data.info.title, 'Tone');
  assert.equal(result.data.info.author, 'Veilink');
  assert.equal(result.data.info.length, 1000);
  const streamInput = await sources.getStreamInput(result.data.info);
  const filters = new FiltersManager();
  const full = await drain(new AudioPipeline({ streamInput, filters, playback: config.playback, binaries: config.binaries }));
  assert.equal(full.packets, 50);
  assert.equal(full.position, 1000);
  const level = toneLevel(channel(full.samples, 0).subarray(4800), 1000);
  assert.ok(Math.abs(level - 0.125 * Math.SQRT1_2) < 0.01, `tone level ${level}`);

  const sought = await drain(new AudioPipeline({ streamInput, filters, startMs: 600, playback: config.playback, binaries: config.binaries }));
  assert.ok(Math.abs(sought.packets - 20) <= 1, `packets after seek ${sought.packets}`);

  filters.update({ lowPass: { smoothing: 100 } });
  const filtered = await drain(new AudioPipeline({ streamInput, filters, playback: config.playback, binaries: config.binaries }));
  assert.ok(rms(filtered.samples.subarray(9600)) < rms(full.samples.subarray(9600)) * 0.5);
});

test('a missing file reports an ffmpeg error', { skip: !hasFfmpeg && 'ffmpeg not installed' }, async () => {
  const config = defaultConfig();
  const pipeline = new AudioPipeline({ streamInput: { input: '/nonexistent/veilink.flac', isFile: true }, filters: new FiltersManager(), playback: config.playback, binaries: config.binaries });
  const error = await new Promise((resolve) => {
    pipeline.on('error', resolve);
    pipeline.start();
  });
  pipeline.close();
  assert.match(error.message, /No such file|does not exist|nonexistent/i);
});
