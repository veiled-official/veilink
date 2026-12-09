import { errorResult, trackResult } from '../utils/loadResult.js';
import { entryToInfo } from '../utils/ytdlp.js';

const TRACK = /^https?:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/([A-Za-z0-9]+)/i;
const ANY = /^https?:\/\/open\.spotify\.com\//i;
const ENTITIES = { '&amp;': '&', '&quot;': '"', '&#x27;': "'", '&#39;': "'", '&lt;': '<', '&gt;': '>' };
const decode = (text) => text.replace(/&(?:amp|quot|lt|gt|#x27|#39);/g, (entity) => ENTITIES[entity]);

export function metaContent(html, property) {
  const match = html.match(new RegExp(`<meta[^>]+property="${property}"[^>]+content="([^"]*)"`, 'i'));
  return match ? decode(match[1]).trim() : null;
}

export function mirrorQuery(info) {
  return `${info.title} ${info.author && info.author !== 'Unknown' ? info.author : ''} audio`.replace(/\s+/g, ' ').trim();
}

export default class SpotifySource {
  constructor({ config, ytdlp, fetcher = globalThis.fetch }) {
    this.name = 'spotify';
    this.searchTerms = ['spsearch'];
    this.priority = 100;
    this.config = config;
    this.ytdlp = ytdlp;
    this.fetcher = fetcher;
  }

  async matches(identifier) {
    return ANY.test(identifier);
  }

  async search() {
    return errorResult('spsearch needs Spotify API credentials. Veilink does not use them. Paste a Spotify track link, or use ytsearch.');
  }

  async fetchText(url) {
    const response = await this.fetcher(url, { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'en' }, signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error('Spotify did not return the track details.');
    return response.text();
  }

  async details(id) {
    const trackUrl = `https://open.spotify.com/track/${id}`;
    const html = await this.fetchText(trackUrl);
    const title = metaContent(html, 'og:title');
    if (title) return { title, author: metaContent(html, 'og:description')?.split('·')[0]?.trim() || 'Unknown', artworkUrl: metaContent(html, 'og:image'), uri: trackUrl };
    const oembed = JSON.parse(await this.fetchText(`https://open.spotify.com/oembed?url=${encodeURIComponent(trackUrl)}`));
    if (!oembed?.title) throw new Error('Could not read the Spotify track details.');
    return { title: oembed.title, author: 'Unknown', artworkUrl: oembed.thumbnail_url ?? null, uri: trackUrl };
  }

  async findMirror(info) {
    const data = await this.ytdlp.info(`ytsearch1:${mirrorQuery(info)}`);
    const entry = data.entries?.find((item) => item?.id);
    if (!entry) throw new Error('No YouTube match was found for this Spotify track.');
    return entryToInfo(entry, 'youtube');
  }

  async resolve(url) {
    const match = url.match(TRACK);
    if (!match) return errorResult('Only Spotify track links work. Albums and playlists are not supported.');
    const details = await this.details(match[1]);
    const mirror = await this.findMirror(details);
    return trackResult({ identifier: match[1], isSeekable: true, length: mirror.length, isStream: false, sourceName: 'spotify', isrc: null, ...details });
  }

  async getStreamInput(info) {
    const mirror = await this.findMirror(info);
    return this.ytdlp.stream(mirror.uri);
  }
}
