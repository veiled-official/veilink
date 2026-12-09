import { emptyResult, playlistResult, searchResult, trackResult } from '../utils/loadResult.js';
import { entryToInfo } from '../utils/ytdlp.js';

const sourceNameOf = (data) => String(data.extractor_key ?? data.ie_key ?? data.extractor ?? 'ytdlp').toLowerCase().split(':')[0];

export default class YtDlpSource {
  constructor({ config, ytdlp }) {
    this.name = 'ytdlp';
    this.searchTerms = ['scsearch'];
    this.priority = 10;
    this.fallback = true;
    this.config = config;
    this.ytdlp = ytdlp;
  }

  async matches(identifier) {
    return /^https?:\/\//i.test(identifier);
  }

  async search(query) {
    const max = this.config.search.maxResults;
    const data = await this.ytdlp.info(`scsearch${max}:${query}`);
    return searchResult((data.entries ?? []).filter(Boolean).slice(0, max).map((entry) => entryToInfo(entry, 'soundcloud')));
  }

  async resolve(url) {
    const data = await this.ytdlp.info(url);
    if (data._type === 'playlist') {
      const infos = (data.entries ?? []).filter(Boolean).map((entry) => entryToInfo(entry, sourceNameOf(entry.ie_key ? entry : data)));
      return infos.length ? playlistResult(data.title ?? 'Playlist', infos) : emptyResult();
    }
    return trackResult(entryToInfo(data, sourceNameOf(data)));
  }

  getStreamInput(info) {
    if (!info.uri) throw new Error('This track has no URL to stream.');
    return this.ytdlp.stream(info.uri);
  }
}
