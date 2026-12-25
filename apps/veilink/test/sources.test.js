import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultConfig } from '../src/bootstrap/config.js';
import { SourceManager } from '../src/managers/sourceManager.js';
import { metaContent, mirrorQuery } from '../src/sources/spotify.js';
import { createYtDlp } from '../src/utils/ytdlp.js';
import './helpers/quiet.js';

function fakeYtDlp(calls) {
  const entry = (id, title) => ({ id, title, duration: 200, channel: 'Chan', thumbnails: [{ url: `https://img/${id}` }] });
  return {
    async info(target) {
      calls.push(['info', target]);
      if (target.startsWith('ytsearch') || target.startsWith('https://music.youtube.com')) return { _type: 'playlist', entries: [entry('v1', 'One'), entry('v2', 'Two')] };
      if (target.startsWith('scsearch')) return { _type: 'playlist', entries: [{ id: 's1', title: 'Sc', duration: 10, uploader: 'U', webpage_url: 'https://soundcloud.com/u/sc' }] };
      if (target.includes('list=')) return { _type: 'playlist', title: 'Mix', entries: [entry('v1', 'One'), entry('v2', 'Two')] };
      if (target.includes('youtube.com/watch')) return { ...entry('v9', 'Nine'), webpage_url: target };
      return { id: 'b1', title: 'Band', duration: 5, uploader: 'B', webpage_url: target, extractor_key: 'Bandcamp' };
    },
    async stream(target) {
      calls.push(['stream', target]);
      return { input: `https://cdn/${encodeURIComponent(target)}`, headers: {}, isFile: false, seekable: true };
    },
  };
}

async function manager(overrides = {}, context = {}) {
  const calls = [];
  const config = defaultConfig({ sources: { local: { enabled: true, basePath: overrides.basePath ?? null } } });
  const sources = new SourceManager({ config, context: { ytdlp: fakeYtDlp(calls), probe: async () => ({ hasAudio: true, durationMs: 3000, title: 'Probed', artist: 'Artist' }), fetcher: context.fetcher ?? (async () => ({ ok: false, headers: new Headers() })) } });
  await sources.load();
  return { sources, calls };
}

test('loads every source plugin file', async () => {
  const { sources } = await manager();
  assert.deepEqual(sources.names, ['spotify', 'youtube', 'local', 'http', 'ytdlp']);
});

test('ytsearch, ytmsearch and scsearch prefixes return search results', async () => {
  const { sources, calls } = await manager();
  const yt = await sources.loadTracks('ytsearch:never gonna');
  assert.equal(yt.loadType, 'search');
  assert.equal(yt.data[0].info.uri, 'https://www.youtube.com/watch?v=v1');
  assert.equal(yt.data[0].info.length, 200000);
  assert.equal(calls[0][1], 'ytsearch10:never gonna');
  assert.equal((await sources.loadTracks('ytmsearch:x')).loadType, 'search');
  const sc = await sources.loadTracks('scsearch:x');
  assert.equal(sc.data[0].info.sourceName, 'soundcloud');
});

test('a plain query uses the default search source', async () => {
  const { sources, calls } = await manager();
  assert.equal((await sources.loadTracks('hello world')).loadType, 'search');
  assert.equal(calls[0][1], 'ytsearch10:hello world');
});

test('YouTube links resolve to a track or a playlist', async () => {
  const { sources } = await manager();
  const single = await sources.loadTracks('https://www.youtube.com/watch?v=v9');
  assert.equal(single.loadType, 'track');
  assert.equal(single.data.info.identifier, 'v9');
  const list = await sources.loadTracks('https://www.youtube.com/watch?v=v2&list=PL1');
  assert.equal(list.loadType, 'playlist');
  assert.equal(list.data.info.selectedTrack, 1);
});

test('other sites go through yt-dlp with their own source name', async () => {
  const { sources } = await manager();
  const result = await sources.loadTracks('https://artist.bandcamp.com/track/x');
  assert.equal(result.data.info.sourceName, 'bandcamp');
  const input = await sources.getStreamInput(result.data.info);
  assert.match(input.input, /^https:\/\/cdn\//);
});

test('direct media URLs use the HTTP source', async () => {
  const { sources } = await manager();
  const result = await sources.loadTracks('https://radio.example/stream.mp3');
  assert.equal(result.data.info.sourceName, 'http');
  assert.equal(result.data.info.length, 3000);
  assert.deepEqual(await sources.getStreamInput(result.data.info), { input: 'https://radio.example/stream.mp3', headers: {}, isFile: false, seekable: true });
});

test('HTTP source detects media by content type', async () => {
  const fetcher = async () => ({ ok: true, headers: new Headers({ 'content-type': 'audio/mpeg', 'icy-name': 'Radio One' }) });
  const { sources } = await manager({}, { fetcher });
  const result = await sources.loadTracks('https://radio.example/live');
  assert.equal(result.data.info.sourceName, 'http');
  assert.equal(result.data.info.isStream, true);
});

test('local files resolve and respect basePath', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'veilink-'));
  const file = join(dir, 'song.mp3');
  await writeFile(file, 'x');
  const { sources } = await manager({ basePath: dir });
  const result = await sources.loadTracks(file);
  assert.equal(result.loadType, 'track');
  assert.equal(result.data.info.title, 'Probed');
  assert.equal((await sources.getStreamInput(result.data.info)).isFile, true);
  const outside = await manager({ basePath: join(dir, 'sub') });
  assert.equal((await outside.sources.loadTracks(file)).loadType, 'error');
});

test('Spotify track links resolve to a YouTube match and other Spotify links fail', async () => {
  const html = '<meta property="og:title" content="Song &amp; Name"/><meta property="og:description" content="Artist · Album · 2020"/>';
  const fetcher = async (url) => ({ ok: true, text: async () => (url.includes('spotify') ? html : ''), headers: new Headers() });
  const { sources, calls } = await manager({}, { fetcher });
  const result = await sources.loadTracks('https://open.spotify.com/track/abc123');
  assert.equal(result.loadType, 'track');
  assert.equal(result.data.info.title, 'Song & Name');
  assert.equal(result.data.info.author, 'Artist');
  assert.equal(result.data.info.sourceName, 'spotify');
  assert.equal(result.data.info.length, 200000);
  assert.ok(calls.some(([, target]) => target === 'ytsearch1:Song & Name Artist audio'));
  const input = await sources.getStreamInput(result.data.info);
  assert.match(input.input, /v1/);
  assert.equal((await sources.loadTracks('https://open.spotify.com/album/x')).loadType, 'error');
  assert.equal((await sources.loadTracks('spsearch:x')).loadType, 'error');
});

test('spotify helpers parse meta tags and build the mirror query', () => {
  assert.equal(metaContent('<meta property="og:title" content="A &quot;B&quot;"/>', 'og:title'), 'A "B"');
  assert.equal(mirrorQuery({ title: 'T', author: 'Unknown' }), 'T audio');
});

test('unknown prefixes and empty input return errors', async () => {
  const { sources } = await manager();
  assert.equal((await sources.loadTracks('dzsearch:x')).loadType, 'error');
  assert.equal((await sources.loadTracks('')).loadType, 'error');
});

test('yt-dlp gets --cookies only when the cookies file exists', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'veilink-cookies-')), 'cookies.txt');
  await writeFile(file, '# Netscape HTTP Cookie File\n');
  const calls = [];
  const run = async (binary, args) => {
    calls.push(args);
    return '{}';
  };
  await createYtDlp({ cookies: file, run }).info('x');
  await createYtDlp({ cookies: `${file}.missing`, run }).info('x');
  await createYtDlp({ run }).info('x');
  assert.deepEqual(calls[0].slice(calls[0].indexOf('--cookies'), calls[0].indexOf('--cookies') + 2), ['--cookies', file]);
  assert.equal(calls[1].includes('--cookies'), false);
  assert.equal(calls[2].includes('--cookies'), false);
});

test('yt-dlp uses IPv4 for searches and streams', async () => {
  const calls = [];
  const run = async (binary, args) => {
    calls.push(args);
    return '{"url":"https://cdn/x"}';
  };
  const ytdlp = createYtDlp({ run });
  await ytdlp.info('ytsearch10:505');
  await ytdlp.stream('https://www.youtube.com/watch?v=v1');
  assert.ok(calls.every((args) => args.includes('--force-ipv4')));
});
