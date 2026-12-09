import { readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Severity } from '../constants.js';
import { probe } from '../utils/ffprobe.js';
import { logger } from '../utils/logger.js';
import { emptyResult, errorResult } from '../utils/loadResult.js';
import { createYtDlp } from '../utils/ytdlp.js';

function describeResult(result) {
  if (result.loadType === 'track') return `track "${result.data?.info?.title}"`;
  if (result.loadType === 'playlist') return `playlist "${result.data?.info?.name}" with ${result.data?.tracks?.length ?? 0} tracks`;
  if (result.loadType === 'search') return `${result.data?.length ?? 0} search results`;
  if (result.loadType === 'error') return `error "${result.data?.message}"`;
  return 'no matches';
}

const SOURCES_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'sources');
const PREFIX = /^([a-z]+):(.+)$/is;

export class SourceManager {
  constructor({ config, context = {} }) {
    this.config = config;
    this.context = {
      config,
      ytdlp: context.ytdlp ?? createYtDlp({ binary: config.binaries.ytdlp, cookies: config.ytdlp?.cookies }),
      probe: context.probe ?? ((target) => probe(target, { binary: config.binaries.ffprobe ?? 'ffprobe' })),
      fetcher: context.fetcher ?? globalThis.fetch,
    };
    this.sources = [];
  }

  async load(directory = SOURCES_DIR) {
    const files = (await readdir(directory)).filter((file) => file.endsWith('.js')).sort();
    for (const file of files) {
      const module = await import(pathToFileURL(join(directory, file)).href);
      this.register(module.default);
    }
    return this;
  }

  register(SourceClass) {
    const source = new SourceClass(this.context);
    if (this.config.sources[source.name]?.enabled === false) return null;
    this.sources = [...this.sources.filter((item) => item.name !== source.name), source].sort((a, b) => b.priority - a.priority);
    logger('debug', 'Sources', `Loaded source ${source.name}.`);
    return source;
  }

  get names() {
    return this.sources.map((source) => source.name);
  }

  byName(name) {
    return this.sources.find((source) => source.name === name) ?? null;
  }

  bySearchTerm(term) {
    return this.sources.find((source) => source.searchTerms.includes(term.toLowerCase())) ?? null;
  }

  async loadTracks(identifier) {
    if (typeof identifier !== 'string' || !identifier.trim()) return errorResult('identifier is required.');
    const trimmed = identifier.trim();
    const started = Date.now();
    logger('debug', 'Sources', `Loading tracks with identifier "${trimmed}".`);
    let result;
    try {
      result = await this.resolveIdentifier(trimmed);
    } catch (error) {
      logger('warn', 'Sources', `loadtracks failed for "${trimmed}" after ${Date.now() - started} ms: ${error.message}`);
      return errorResult(error.message, Severity.FAULT);
    }
    const level = result.loadType === 'error' ? 'warn' : 'info';
    logger(level, 'Sources', () => `loadtracks "${trimmed}" returned ${describeResult(result)} in ${Date.now() - started} ms.`);
    return result;
  }

  async resolveIdentifier(trimmed) {
    const prefix = trimmed.match(PREFIX);
    if (prefix && !/^https?$/i.test(prefix[1]) && !/^file$/i.test(prefix[1])) {
      const source = this.bySearchTerm(prefix[1]);
      if (!source) {
        logger('debug', 'Sources', `No source handles the ${prefix[1]}: prefix.`);
        return errorResult(`No enabled source handles the ${prefix[1]}: prefix.`);
      }
      logger('debug', 'Sources', `Searching ${source.name} for "${prefix[2].trim()}".`);
      return source.search(prefix[2].trim(), prefix[1].toLowerCase());
    }
    for (const source of this.sources) {
      if (await source.matches(trimmed)) {
        logger('debug', 'Sources', `Resolving with ${source.name} for ${trimmed}.`);
        return source.resolve(trimmed);
      }
    }
    if (/^[a-z]+:\/\//i.test(trimmed)) {
      logger('debug', 'Sources', `No source found for URL ${trimmed}.`);
      return emptyResult();
    }
    const fallback = this.byName(this.config.search.defaultSource);
    if (!fallback?.searchTerms.length) {
      logger('debug', 'Sources', `Default source ${this.config.search.defaultSource} is not available for search.`);
      return emptyResult();
    }
    logger('debug', 'Sources', `Searching default source ${fallback.name} for "${trimmed}".`);
    return fallback.search(trimmed, fallback.searchTerms[0]);
  }

  async getStreamInput(info) {
    const source = this.byName(info.sourceName) ?? (info.uri?.startsWith('http') ? this.sources.find((item) => item.fallback) : null);
    if (!source) throw new Error(`No enabled source can play tracks from ${info.sourceName}.`);
    const started = Date.now();
    logger('debug', 'Sources', `Resolving stream for "${info.title}" with ${source.name}.`);
    const input = await source.getStreamInput(info);
    logger('debug', 'Sources', `Stream for "${info.title}" ready in ${Date.now() - started} ms.`);
    return input;
  }
}
