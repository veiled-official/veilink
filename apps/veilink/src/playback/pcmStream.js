import { spawn as nodeSpawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { CHANNELS, FRAME_BYTES, SAMPLE_RATE } from '../constants.js';

export function buildFfmpegArgs({ input, headers, isFile, startMs = 0, seekable = true }) {
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin'];
  if (!isFile) {
    args.push('-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5');
    const headerText = Object.entries(headers ?? {}).map(([key, value]) => `${key}: ${value}\r\n`).join('');
    if (headerText) args.push('-headers', headerText);
  }
  if (seekable && startMs > 0) args.push('-ss', (startMs / 1000).toFixed(3));
  args.push('-i', input, '-vn', '-map_metadata', '-1', '-f', 's16le', '-ar', String(SAMPLE_RATE), '-ac', String(CHANNELS), 'pipe:1');
  return args;
}

export class PcmStream extends EventEmitter {
  constructor(streamInput, { ffmpeg = 'ffmpeg', spawn = nodeSpawn, startBufferFrames = 10, maxBufferFrames = 250, resumeBufferFrames = 100, startMs = 0 } = {}) {
    super();
    this.streamInput = streamInput;
    this.options = { ffmpeg, spawn, startBufferFrames, maxBufferFrames, resumeBufferFrames, startMs };
    this.chunks = [];
    this.buffered = 0;
    this.finished = false;
    this.ready = false;
    this.closed = false;
    this.stderr = '';
  }

  start() {
    const args = buildFfmpegArgs({ ...this.streamInput, startMs: this.options.startMs });
    this.process = this.options.spawn(this.options.ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    this.process.stdout.on('data', (chunk) => this.push(chunk));
    this.process.stdout.on('end', () => this.finish());
    this.process.stderr?.on('data', (data) => { this.stderr = (this.stderr + data).slice(-4000); });
    this.process.on('error', (error) => this.fail(new Error(`ffmpeg failed to start: ${error.message}`)));
    this.process.on('close', (code) => {
      if (code && code !== 0 && !this.closed && this.buffered === 0 && !this.ready) this.fail(new Error(this.lastError() || `ffmpeg exited with code ${code}`));
    });
    return this;
  }

  lastError() {
    return this.stderr.trim().split('\n').pop() ?? '';
  }

  push(chunk) {
    if (this.closed) return;
    this.chunks.push(chunk);
    this.buffered += chunk.length;
    if (!this.ready && this.buffered >= this.options.startBufferFrames * FRAME_BYTES) this.markReady();
    if (this.buffered >= this.options.maxBufferFrames * FRAME_BYTES && !this.process.stdout.isPaused()) this.process.stdout.pause();
  }

  markReady() {
    this.ready = true;
    this.emit('ready');
  }

  finish() {
    if (this.closed) return;
    this.finished = true;
    if (!this.ready) {
      if (this.buffered > 0) this.markReady();
      else this.fail(new Error(this.lastError() || 'No audio could be decoded.'));
    }
  }

  fail(error) {
    if (this.closed || this.failed) return;
    this.failed = true;
    this.emit('error', error);
  }

  readFrame() {
    if (this.buffered < FRAME_BYTES) {
      if (this.finished && this.buffered > 0) {
        const last = Buffer.alloc(FRAME_BYTES);
        Buffer.concat(this.chunks).copy(last);
        this.chunks = [];
        this.buffered = 0;
        return last;
      }
      return this.finished ? 'end' : null;
    }
    const joined = this.chunks.length === 1 ? this.chunks[0] : Buffer.concat(this.chunks);
    const frame = joined.subarray(0, FRAME_BYTES);
    const rest = joined.subarray(FRAME_BYTES);
    this.chunks = rest.length ? [rest] : [];
    this.buffered = rest.length;
    if (this.process?.stdout.isPaused() && this.buffered <= this.options.resumeBufferFrames * FRAME_BYTES) this.process.stdout.resume();
    return Buffer.from(frame);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.chunks = [];
    this.buffered = 0;
    this.process?.kill('SIGKILL');
  }
}
