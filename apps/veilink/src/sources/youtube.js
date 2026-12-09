import { emptyResult, playlistResult, searchResult, trackResult } from '../utils/loadResult.js';
import { entryToInfo } from '../utils/ytdlp.js';

const PATTERN = /^https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)\//i;

export default class YouTubeSource {
  constructor({ config, ytdlp }) {
    this.name = 'youtube';
    this.searchTerms = ['ytsearch', 'ytmsearch'];
    this.priority = 90;
    this.config = config;
    this.ytdlp = ytdlp;
  }

  async matches(identifier) {
    return PATTERN.test(identifier);
  }

  async search(query, term) {
    const max = this.config.search.maxResults;
    const target = term === 'ytmsearch' ? `https://music.youtube.com/search?q=${encodeURIComponent(query)}` : `ytsearch${max}:${query}`;
    const data = await this.ytdlp.info(target);
    const entries = (data.entries ?? []).filter((entry) => entry?.id).slice(0, max);
    return searchResult(entries.map((entry) => entryToInfo(entry, 'youtube')));
  }

  async resolve(url) {
    const data = await this.ytdlp.info(url);
    if (data._type === 'playlist') {
      const infos = (data.entries ?? []).filter((entry) => entry?.id).map((entry) => entryToInfo(entry, 'youtube'));
      if (!infos.length) return emptyResult();
      const selectedId = new URL(url).searchParams.get('v');
      return playlistResult(data.title ?? 'YouTube playlist', infos, selectedId ? infos.findIndex((info) => info.identifier === selectedId) : -1);
    }
    return trackResult(entryToInfo(data, 'youtube'));
  }

  getStreamInput(info) {
    return this.ytdlp.stream(info.uri ?? `https://www.youtube.com/watch?v=${info.identifier}`);
  }
}
