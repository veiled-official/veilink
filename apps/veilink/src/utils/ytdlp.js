import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { runProcess } from './childProcess.js';
import { logger } from './logger.js';

const BASE_ARGS = ['--quiet', '--no-warnings', '--ignore-config', '--force-ipv4'];

export function cookieArgs(cookies) {
  if (!cookies) return [];
  const file = resolve(cookies);
  if (!existsSync(file)) {
    logger('warn', 'Sources', `yt-dlp cookies file not found: ${file}. Veilink runs yt-dlp without cookies.`);
    return [];
  }
  logger('info', 'Sources', `yt-dlp uses the cookies file ${file}.`);
  return ['--cookies', file];
}

export function createYtDlp({ binary = 'yt-dlp', cookies = null, run = runProcess } = {}) {
  const baseArgs = [...BASE_ARGS, ...cookieArgs(cookies)];
  async function json(target, extra = []) {
    const output = await run(binary, [...baseArgs, '-J', ...extra, target], { timeoutMs: 45000 });
    return JSON.parse(output);
  }

  return {
    info: (target) => json(target, ['--flat-playlist']),
    single: (target) => json(target, ['--no-playlist']),
    async stream(target) {
      const data = await json(target, ['--no-playlist', '-f', 'bestaudio/best']);
      const format = data.requested_downloads?.[0] ?? data;
      const url = format.url ?? data.url;
      if (!url) throw new Error('yt-dlp did not return a playable URL.');
      return { input: url, headers: format.http_headers ?? data.http_headers ?? {}, isFile: false, seekable: !data.is_live };
    },
  };
}

export function pickThumbnail(entry) {
  if (typeof entry.thumbnail === 'string') return entry.thumbnail;
  const list = Array.isArray(entry.thumbnails) ? entry.thumbnails : [];
  return list.length ? list[list.length - 1].url ?? null : null;
}

export function entryToInfo(entry, sourceName) {
  const isStream = Boolean(entry.is_live || entry.live_status === 'is_live');
  const uri = entry.webpage_url ?? (entry.url?.startsWith('http') ? entry.url : null) ?? (sourceName === 'youtube' && entry.id ? `https://www.youtube.com/watch?v=${entry.id}` : null);
  return {
    identifier: String(entry.id ?? uri ?? ''),
    isSeekable: !isStream,
    author: entry.channel ?? entry.uploader ?? entry.artist ?? 'Unknown',
    length: isStream ? 0 : Math.round((entry.duration ?? 0) * 1000),
    isStream,
    position: 0,
    title: entry.title ?? entry.track ?? 'Unknown',
    uri,
    artworkUrl: pickThumbnail(entry),
    isrc: entry.isrc ?? null,
    sourceName,
  };
}
