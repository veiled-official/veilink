import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTrack } from '../src/utils/trackCodec.js';
import { TRACK_INFO, VOICE, openSession, request, startServer } from './helpers/harness.js';

test('changing the voice lane closes the pipeline and restarts it after the new join', async (t) => {
  const ctx = await startServer();
  t.after(() => ctx.close());
  const client = await openSession(ctx.server);
  t.after(() => client.close());
  const path = `/v4/sessions/${client.sessionId}/players/room-v`;
  await request(ctx.base, path, { method: 'PATCH', body: { voice: VOICE, track: { encoded: buildTrack(TRACK_INFO).encoded } } });
  await client.waitFor((m) => m.type === 'TrackStartEvent');
  const firstPipeline = ctx.pipelines[0];
  await request(ctx.base, path, { method: 'PATCH', body: { voice: { ...VOICE, laneId: 'lane-2' } } });
  assert.equal(firstPipeline.closed, true);
  assert.equal(ctx.connections[0].state, 'closed');
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(ctx.pipelines.length, 2);
  assert.equal(ctx.pipelines[1].closed, false);
});
