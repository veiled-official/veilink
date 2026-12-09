import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { buildTrack } from '../src/utils/trackCodec.js';
import { TRACK_INFO, VOICE, connectWs, openSession, request, startServer } from './helpers/harness.js';

async function playOn(base, sessionId, guildId) {
  const res = await request(base, `/v4/sessions/${sessionId}/players/${guildId}`, { method: 'PATCH', body: { voice: VOICE, track: { encoded: buildTrack(TRACK_INFO).encoded } } });
  assert.equal(res.status, 200);
}

test('session resume', async (t) => {
  const ctx = await startServer();
  t.after(() => ctx.close());

  await t.test('rejects a WebSocket without the required headers', async () => {
    await assert.rejects(connectWs(ctx.server, { auth: null }).opened, (error) => error.status === 401);
    await assert.rejects(connectWs(ctx.server, { userId: '' }).opened, (error) => error.status === 400);
    await assert.rejects(connectWs(ctx.server, { clientName: '' }).opened, (error) => error.status === 400);
  });

  await t.test('a resumable session keeps players and replays queued events', async () => {
    const first = await openSession(ctx.server);
    await request(ctx.base, `/v4/sessions/${first.sessionId}`, { method: 'PATCH', body: { resuming: true, timeout: 10 } });
    await playOn(ctx.base, first.sessionId, 'room-r');
    await first.waitFor((m) => m.type === 'TrackStartEvent');
    await first.close();
    await sleep(50);

    const stopped = await request(ctx.base, `/v4/sessions/${first.sessionId}/players/room-r`, { method: 'PATCH', body: { track: { encoded: null } } });
    assert.equal(stopped.status, 200);

    const second = connectWs(ctx.server, { sessionId: first.sessionId });
    await second.opened;
    const ready = await second.waitFor((m) => m.op === 'ready');
    assert.deepEqual(ready, { op: 'ready', resumed: true, sessionId: first.sessionId });
    const replayed = await second.waitFor((m) => m.type === 'TrackEndEvent');
    assert.equal(replayed.reason, 'stopped');
    assert.equal(replayed.guildId, 'room-r');
    const players = await (await request(ctx.base, `/v4/sessions/${first.sessionId}/players`)).json();
    assert.equal(players.length, 1);
    assert.equal(players[0].voice.connected, true);
    await second.close();
  });

  await t.test('a session without resuming is destroyed on disconnect', async () => {
    const client = await openSession(ctx.server);
    await playOn(ctx.base, client.sessionId, 'room-n');
    await client.waitFor((m) => m.type === 'TrackStartEvent');
    const connection = ctx.connections.at(-1);
    await client.close();
    await sleep(50);
    assert.equal(connection.state, 'closed');
    assert.equal((await request(ctx.base, `/v4/sessions/${client.sessionId}/players`)).status, 404);

    const again = connectWs(ctx.server, { sessionId: client.sessionId });
    await again.opened;
    const ready = await again.waitFor((m) => m.op === 'ready');
    assert.equal(ready.resumed, false);
    assert.notEqual(ready.sessionId, client.sessionId);
    await again.close();
  });

  await t.test('a paused session is destroyed when its timeout expires', async () => {
    const client = await openSession(ctx.server);
    await request(ctx.base, `/v4/sessions/${client.sessionId}`, { method: 'PATCH', body: { resuming: true, timeout: 1 } });
    await playOn(ctx.base, client.sessionId, 'room-t');
    await client.waitFor((m) => m.type === 'TrackStartEvent');
    const connection = ctx.connections.at(-1);
    await client.close();
    await sleep(100);
    assert.equal(ctx.server.sessions.isResumable(client.sessionId), true);
    await sleep(1200);
    assert.equal(ctx.server.sessions.isResumable(client.sessionId), false);
    assert.equal(connection.state, 'closed');
  });

  await t.test('a different User-Id cannot take over a paused session', async () => {
    const client = await openSession(ctx.server);
    await request(ctx.base, `/v4/sessions/${client.sessionId}`, { method: 'PATCH', body: { resuming: true, timeout: 10 } });
    await client.close();
    await sleep(50);
    const intruder = connectWs(ctx.server, { sessionId: client.sessionId, userId: 'someone-else' });
    await intruder.opened;
    const ready = await intruder.waitFor((m) => m.op === 'ready');
    assert.equal(ready.resumed, false);
    assert.equal(ctx.server.sessions.get(client.sessionId), null);
    await intruder.close();
  });
});
