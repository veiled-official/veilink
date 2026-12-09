import { basename } from 'node:path';
import { trackResult } from '../utils/loadResult.js';

const MEDIA_EXTENSION = /\.(?:mp3|ogg|oga|opus|flac|wav|m4a|aac|webm|mka|m3u8|pls)(?:$|\?)/i;
const MEDIA_TYPE = /^(?:audio\/|video\/|application\/(?:ogg|vnd\.apple\.mpegurl|x-mpegurl))/i;

export default class HttpSource {
  constructor({ config, probe, fetcher = globalThis.fetch }) {
    this.name = 'http';
    this.searchTerms = [];
    this.priority = 70;
    this.config = config;
    this.probe = probe;
    this.fetcher = fetcher;
  }

  async headers(url) {
    try {
      const response = await this.fetcher(url, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(5000) });
      return response.ok ? response.headers : null;
    } catch {
      return null;
    }
  }

  async matches(identifier) {
    if (!/^https?:\/\//i.test(identifier)) return false;
    if (MEDIA_EXTENSION.test(new URL(identifier).pathname)) return true;
    const headers = await this.headers(identifier);
    return Boolean(headers && MEDIA_TYPE.test(headers.get('content-type') ?? ''));
  }

  async resolve(url) {
    const headers = await this.headers(url);
    const type = headers?.get('content-type') ?? '';
    const icy = headers?.get('icy-name') ?? null;
    const probed = await this.probe(url).catch(() => null);
    const isStream = Boolean(icy || /mpegurl/i.test(type) || !probed?.durationMs);
    return trackResult({
      identifier: url,
      isSeekable: !isStream,
      author: probed?.artist ?? 'Unknown',
      length: isStream ? 0 : probed.durationMs,
      isStream,
      title: probed?.title ?? icy ?? (decodeURIComponent(basename(new URL(url).pathname)) || url),
      uri: url,
      sourceName: 'http',
    });
  }

  getStreamInput(info) {
    return { input: info.uri ?? info.identifier, headers: {}, isFile: false, seekable: info.isSeekable };
  }
}
