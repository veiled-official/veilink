import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadConfig } from '../src/bootstrap/config.js';
import { closeLogger, configureLogger, debugEnabled, logger } from '../src/utils/logger.js';
import { maskSecret, redactText, summarizeBody } from '../src/utils/redact.js';

function capture(run) {
  const lines = [];
  const original = { log: console.log, warn: console.warn, error: console.error };
  console.log = console.warn = console.error = (line) => lines.push(line);
  try {
    run();
  } finally {
    Object.assign(console, original);
  }
  return lines;
}

const TOKEN = 'app123fakeappid.fakeSecretValue-000000';

test('redaction masks bot tokens, bearer headers and secret body fields', () => {
  assert.equal(redactText(`token ${TOKEN} end`), 'token app123fakeappid.*** end');
  assert.equal(redactText('Authorization: Bearer abc123'), 'Authorization: Bearer ***');
  assert.equal(redactText('the bot attached the relay'), 'the bot attached the relay');
  assert.equal(maskSecret('abcdefgh'), 'abcd***');
  const body = summarizeBody({ voice: { token: TOKEN, laneId: 'lane' }, password: 'hunter2' });
  assert.ok(!body.includes('fakeSecretValue'));
  assert.ok(!body.includes('hunter2'));
  assert.ok(body.includes('"laneId":"lane"'));
});

test('debug lines appear only for enabled categories', () => {
  configureLogger({ level: 'debug', color: false, debug: { request: true, relay: false } });
  const lines = capture(() => {
    logger('debug', 'Request', 'GET /v4/info');
    logger('debug', 'Relay', 'hidden');
    logger('debug', 'Stats', 'hidden');
    logger('info', 'Relay', 'shown');
  });
  assert.equal(lines.length, 2);
  assert.match(lines[0], /\[DEBUG\] \[Request\] GET \/v4\/info$/);
  assert.match(lines[1], /\[INFO \] \[Relay\] shown$/);
  configureLogger({ level: 'debug', color: false, debug: { all: true, stats: false } });
  assert.equal(debugEnabled('relay'), true);
  assert.equal(debugEnabled('stats'), false);
  configureLogger({ level: 'info', color: false, debug: { all: true } });
  assert.equal(debugEnabled('relay'), false);
  configureLogger({ level: 'silent' });
});

test('VEILINK_LOG_DEBUG turns on debug level and the named categories', async () => {
  const config = await loadConfig({ cwd: tmpdir(), env: { VEILINK_LOG_DEBUG: 'request, voice' } });
  assert.equal(config.logging.level, 'debug');
  assert.equal(config.logging.debug.request, true);
  assert.equal(config.logging.debug.voice, true);
  assert.equal(config.logging.debug.player, false);
  const all = await loadConfig({ cwd: tmpdir(), env: { VEILINK_LOG_DEBUG: 'all' } });
  assert.equal(all.logging.debug.all, true);
  assert.equal(all.logging.debug.relay, undefined);
});

test('file logging writes redacted lines to a daily file', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'veilink-logs-'));
  configureLogger({ level: 'info', color: false, file: { enabled: true, path: directory } });
  capture(() => logger('warn', 'Voice', `token ${TOKEN}`));
  closeLogger();
  configureLogger({ level: 'silent' });
  await new Promise((resolve) => setTimeout(resolve, 50));
  const [file] = readdirSync(directory);
  assert.match(file, /^veilink-\d{4}-\d{2}-\d{2}\.log$/);
  const text = readFileSync(join(directory, file), 'utf8');
  assert.match(text, /\[WARN \] \[Voice\] token app123fakeappid\.\*\*\*/);
});
