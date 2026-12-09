import { existsSync, statSync } from 'node:fs';
import { basename, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { errorResult, trackResult } from '../utils/loadResult.js';

export default class LocalSource {
  constructor({ config, probe }) {
    this.name = 'local';
    this.searchTerms = [];
    this.priority = 80;
    this.basePath = config.sources.local?.basePath ? resolve(config.sources.local.basePath) : null;
    this.probe = probe;
  }

  toPath(identifier) {
    if (identifier.startsWith('file://')) return fileURLToPath(identifier);
    return isAbsolute(identifier) ? identifier : null;
  }

  allowed(path) {
    if (!this.basePath) return true;
    const rel = relative(this.basePath, resolve(path));
    return rel && !rel.startsWith('..') && !isAbsolute(rel);
  }

  async matches(identifier) {
    const path = this.toPath(identifier);
    return Boolean(path && existsSync(path) && statSync(path).isFile());
  }

  async resolve(identifier) {
    const path = resolve(this.toPath(identifier));
    if (!this.allowed(path)) return errorResult('This file is outside the configured local basePath.');
    const probed = await this.probe(path);
    if (!probed.hasAudio) return errorResult('This file has no audio stream.');
    return trackResult({
      identifier: path,
      isSeekable: true,
      author: probed.artist ?? 'Unknown',
      length: probed.durationMs ?? 0,
      isStream: false,
      title: probed.title ?? basename(path),
      uri: path,
      sourceName: 'local',
    });
  }

  getStreamInput(info) {
    if (!this.allowed(info.identifier)) throw new Error('This file is outside the configured local basePath.');
    return { input: info.identifier, headers: {}, isFile: true, seekable: true };
  }
}
