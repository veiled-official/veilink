import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTrack, decodeTrack, encodeTrack } from '../src/utils/trackCodec.js';
import './helpers/quiet.js';

const LAVALINK_DOCS_TRACK = 'QAAAjQIAJVJpY2sgQXN0bGV5IC0gTmV2ZXIgR29ubmEgR2l2ZSBZb3UgVXAADlJpY2tBc3RsZXlWRVZPAAAAAAADPCAAC2RRdzR3OVdnWGNRAAEAK2h0dHBzOi8vd3d3LnlvdXR1YmUuY29tL3dhdGNoP3Y9ZFF3NHc5V2dYY1EAB3lvdXR1YmUAAAAAAAAAAA==';

test('decodes the example track from the Lavalink v4 docs', () => {
  const info = decodeTrack(LAVALINK_DOCS_TRACK);
  assert.equal(info.title, 'Rick Astley - Never Gonna Give You Up');
  assert.equal(info.author, 'RickAstleyVEVO');
  assert.equal(info.length, 212000);
  assert.equal(info.identifier, 'dQw4w9WgXcQ');
  assert.equal(info.uri, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(info.sourceName, 'youtube');
  assert.equal(info.isStream, false);
});

test('encode then decode keeps every field, including non-ASCII text', () => {
  const info = { identifier: 'id-1', isSeekable: true, author: 'Björk 日本', length: 1234567, isStream: false, position: 0, title: 'Jóga — live', uri: 'https://example.test/a', artworkUrl: 'https://example.test/a.jpg', isrc: 'ISRC123', sourceName: 'http' };
  assert.deepEqual(decodeTrack(encodeTrack(info)), info);
});

test('buildTrack returns the Lavalink track object shape', () => {
  const track = buildTrack({ identifier: 'x', title: 't', author: 'a', length: 5, sourceName: 's' });
  assert.deepEqual(Object.keys(track), ['encoded', 'info', 'pluginInfo', 'userData']);
  assert.equal(track.info.isSeekable, true);
});

test('rejects garbage', () => {
  assert.throws(() => decodeTrack(''), /empty/);
  assert.throws(() => decodeTrack('AAAA'), /Decode Error/);
});
