import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTrack } from '../src/utils/trackCodec.js';
import { TRACK_INFO, VOICE, openSession, request, startServer } from './helpers/harness.js';

test('REST routes', async (t) => {
  const ctx = await startServer();
  t.after(() => ctx.close());
  const { base } = ctx;

  await t.test('rejects requests without the password', async () => {
    const res = await request(base, '/v4/info', { auth: null });
    assert.equal(res.status, 401);
    assert.equal(await res.text(), 'Unauthorized');
  });

  await t.test('accepts a Bearer password', async () => {
    assert.equal((await request(base, '/v4/info', { auth: 'Bearer test-password' })).status, 200);
  });

  await t.test('GET /version returns the plain version', async () => {
    const res = await request(base, '/version');
    assert.equal(res.status, 200);
    assert.equal(await res.text(), '0.1.0');
  });

  await t.test('GET /v4/info lists sources and filters', async () => {
    const info = await (await request(base, '/v4/info')).json();
    assert.equal(info.version.semver, '0.1.0');
    assert.deepEqual(info.sourceManagers, ['youtube']);
    assert.ok(info.filters.includes('timescale'));
    assert.equal(info.voiceTransport, 'veiled');
  });

  await t.test('GET /v4/stats has the Lavalink shape', async () => {
    const stats = await (await request(base, '/v4/stats')).json();
    for (const key of ['players', 'playingPlayers', 'uptime', 'memory', 'cpu', 'frameStats']) assert.ok(key in stats, key);
    assert.equal(stats.frameStats, null);
  });

  await t.test('GET /v4/loadtracks returns a load result', async () => {
    const result = await (await request(base, '/v4/loadtracks?identifier=ytsearch%3Ahello')).json();
    assert.equal(result.loadType, 'track');
    assert.equal(result.data.info.title, 'ytsearch:hello');
    assert.equal((await request(base, '/v4/loadtracks')).status, 400);
  });

  await t.test('decodetrack and decodetracks round-trip an encoded track', async () => {
    const { encoded } = buildTrack(TRACK_INFO);
    const single = await (await request(base, `/v4/decodetrack?encodedTrack=${encodeURIComponent(encoded)}`)).json();
    assert.equal(single.info.title, 'Test Song');
    assert.equal(single.info.length, 180000);
    const batch = await (await request(base, '/v4/decodetracks', { method: 'POST', body: [encoded, encoded] })).json();
    assert.equal(batch.length, 2);
    assert.equal((await request(base, '/v4/decodetrack?encodedTrack=notatrack')).status, 400);
    assert.equal((await request(base, '/v4/decodetracks', { method: 'POST', body: { nope: true } })).status, 400);
  });

  await t.test('encodetrack and encodedtracks produce decodable tracks', async () => {
    const one = await (await request(base, `/v4/encodetrack?track=${encodeURIComponent(JSON.stringify(TRACK_INFO))}`)).json();
    assert.equal(one, buildTrack(TRACK_INFO).encoded);
    const many = await (await request(base, '/v4/encodedtracks', { method: 'POST', body: [TRACK_INFO] })).json();
    assert.deepEqual(many, [one]);
  });

  await t.test('unknown routes return 404 and wrong methods return 405', async () => {
    assert.equal((await request(base, '/v4/nope')).status, 404);
    assert.equal((await request(base, '/v4/info', { method: 'POST', body: {} })).status, 405);
  });

  await t.test('session and player routes return 404 for an unknown session', async () => {
    assert.equal((await request(base, '/v4/sessions/missing', { method: 'PATCH', body: {} })).status, 404);
    assert.equal((await request(base, '/v4/sessions/missing/players')).status, 404);
  });

  await t.test('player lifecycle over REST', async (st) => {
    const client = await openSession(ctx.server);
    st.after(() => client.close());
    const players = `/v4/sessions/${client.sessionId}/players`;

    assert.deepEqual(await (await request(base, players)).json(), []);
    assert.equal((await request(base, `${players}/room-1`)).status, 404);

    const badVoice = await request(base, `${players}/room-1`, { method: 'PATCH', body: { voice: { laneId: 'x' } } });
    assert.equal(badVoice.status, 400);
    const badFilter = await request(base, `${players}/room-1`, { method: 'PATCH', body: { filters: { nope: {} } } });
    assert.equal(badFilter.status, 400);
    const badVolume = await request(base, `${players}/room-1`, { method: 'PATCH', body: { volume: 5000 } });
    assert.equal(badVolume.status, 400);

    const { encoded } = buildTrack(TRACK_INFO);
    const patched = await request(base, `${players}/room-1`, { method: 'PATCH', body: { voice: VOICE, track: { encoded, userData: { requester: 'u1' } }, volume: 80 } });
    assert.equal(patched.status, 200);
    const json = await patched.json();
    assert.equal(json.guildId, 'room-1');
    assert.equal(json.volume, 80);
    assert.equal(json.voice.laneId, 'lane-1');
    assert.equal(json.voice.signaling, 'relay');
    assert.equal(JSON.stringify(json).includes('secretvalue'), false);

    const start = await client.waitFor((m) => m.op === 'event' && m.type === 'TrackStartEvent');
    assert.equal(start.guildId, 'room-1');
    assert.equal(start.track.info.title, 'Test Song');
    assert.deepEqual(start.track.userData, { requester: 'u1' });

    const updated = await (await request(base, `${players}/room-1`, { method: 'PATCH', body: { paused: true, filters: { timescale: { speed: 1.25 }, volume: 0.8 } } })).json();
    assert.equal(updated.paused, true);
    assert.deepEqual(updated.filters.timescale, { speed: 1.25 });
    assert.equal(updated.filters.volume, 0.8);

    const sought = await (await request(base, `${players}/room-1`, { method: 'PATCH', body: { position: 60000 } })).json();
    assert.equal(sought.state.position, 60000);

    const kept = await request(base, `${players}/room-1?noReplace=true`, { method: 'PATCH', body: { track: { identifier: 'other' } } });
    assert.equal((await kept.json()).track.info.title, 'Test Song');

    const replaced = await (await request(base, `${players}/room-1`, { method: 'PATCH', body: { track: { identifier: 'other' } } })).json();
    assert.equal(replaced.track.info.title, 'other');
    const end = await client.waitFor((m) => m.type === 'TrackEndEvent' && m.reason === 'replaced');
    assert.equal(end.track.info.title, 'Test Song');

    const notSingle = await request(base, `${players}/room-1`, { method: 'PATCH', body: { track: { identifier: 'none' } } });
    assert.equal(notSingle.status, 400);

    const stopped = await (await request(base, `${players}/room-1`, { method: 'PATCH', body: { track: { encoded: null } } })).json();
    assert.equal(stopped.track, null);
    await client.waitFor((m) => m.type === 'TrackEndEvent' && m.reason === 'stopped');

    assert.equal((await (await request(base, players)).json()).length, 1);
    assert.equal((await request(base, `${players}/room-1`, { method: 'DELETE' })).status, 204);
    assert.equal((await request(base, `${players}/room-1`)).status, 404);
    assert.equal(ctx.connections[0].state, 'closed');
  });

  await t.test('PATCH /v4/sessions/:id updates resuming and timeout', async (st) => {
    const client = await openSession(ctx.server);
    st.after(() => client.close());
    const res = await request(base, `/v4/sessions/${client.sessionId}`, { method: 'PATCH', body: { resuming: true, timeout: 30 } });
    assert.deepEqual(await res.json(), { resuming: true, timeout: 30 });
    assert.equal((await request(base, `/v4/sessions/${client.sessionId}`, { method: 'PATCH', body: { timeout: -1 } })).status, 400);
  });
});
