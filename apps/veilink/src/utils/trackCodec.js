function encodeModifiedUtf8(value) {
  const bytes = [];
  const text = String(value);
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    if (ch >= 0x0001 && ch <= 0x007f) bytes.push(ch);
    else if (ch <= 0x07ff) bytes.push(0xc0 | ((ch >> 6) & 0x1f), 0x80 | (ch & 0x3f));
    else bytes.push(0xe0 | ((ch >> 12) & 0x0f), 0x80 | ((ch >> 6) & 0x3f), 0x80 | (ch & 0x3f));
  }
  if (bytes.length > 65535) throw new Error('Encode Error: UTF string too long');
  const length = Buffer.alloc(2);
  length.writeUInt16BE(bytes.length);
  return Buffer.concat([length, Buffer.from(bytes)]);
}

class Reader {
  constructor(buffer) {
    this.buffer = buffer;
    this.position = 0;
  }

  ensure(size) {
    if (this.position + size > this.buffer.length) throw new Error(`Unexpected end of buffer (need ${size} bytes)`);
  }

  byte() {
    this.ensure(1);
    return this.buffer[this.position++];
  }

  long() {
    this.ensure(8);
    const value = this.buffer.readBigInt64BE(this.position);
    this.position += 8;
    return Number(value);
  }

  utf() {
    this.ensure(2);
    const length = this.buffer.readUInt16BE(this.position);
    this.position += 2;
    this.ensure(length);
    const end = this.position + length;
    let out = '';
    while (this.position < end) {
      const c = this.buffer[this.position];
      if (c < 0x80) {
        out += String.fromCharCode(c);
        this.position += 1;
      } else if ((c & 0xe0) === 0xc0) {
        out += String.fromCharCode(((c & 0x1f) << 6) | (this.buffer[this.position + 1] & 0x3f));
        this.position += 2;
      } else if ((c & 0xf0) === 0xe0) {
        out += String.fromCharCode(((c & 0x0f) << 12) | ((this.buffer[this.position + 1] & 0x3f) << 6) | (this.buffer[this.position + 2] & 0x3f));
        this.position += 3;
      } else {
        throw new Error('Malformed utf');
      }
    }
    if (this.position !== end) throw new Error('Malformed utf');
    return out;
  }

  nullableUtf() {
    return this.byte() !== 0 ? this.utf() : null;
  }
}

export function encodeTrack(info) {
  if (!info || typeof info !== 'object') throw new Error('Encode Error: Input track must be a valid object');
  const chunks = [];
  const byte = (value) => chunks.push(Buffer.from([value & 0xff]));
  const long = (value) => {
    const buffer = Buffer.alloc(8);
    buffer.writeBigInt64BE(BigInt(Math.trunc(value ?? 0)));
    chunks.push(buffer);
  };
  const utf = (value) => chunks.push(encodeModifiedUtf8(value ?? ''));
  const nullable = (value) => {
    if (value === null || value === undefined) byte(0);
    else {
      byte(1);
      utf(value);
    }
  };

  byte(3);
  utf(info.title);
  utf(info.author);
  long(info.length);
  utf(info.identifier);
  byte(info.isStream ? 1 : 0);
  nullable(info.uri ?? null);
  nullable(info.artworkUrl ?? null);
  nullable(info.isrc ?? null);
  utf(info.sourceName);
  long(info.position ?? 0);

  const message = Buffer.concat(chunks);
  const header = Buffer.alloc(4);
  header.writeInt32BE((message.length & 0x3fffffff) | (1 << 30));
  return Buffer.concat([header, message]).toString('base64');
}

export function decodeTrack(encoded) {
  if (typeof encoded !== 'string' || !encoded) throw new Error('Decode Error: Input string is null or empty');
  const reader = new Reader(Buffer.from(encoded, 'base64'));
  const header = reader.buffer.length >= 4 ? reader.buffer.readInt32BE(0) : 0;
  reader.position = 4;
  const size = header & 0x3fffffff;
  if (size === 0 || size + 4 > reader.buffer.length) throw new Error('Decode Error: Invalid message size');
  const flags = (header >>> 30) & 0x3;
  const version = flags & 1 ? reader.byte() : 1;
  if (version < 1 || version > 3) throw new Error(`Decode Error: Unsupported track version ${version}`);

  const info = {
    identifier: '',
    isSeekable: false,
    author: '',
    length: 0,
    isStream: false,
    position: 0,
    title: '',
    uri: null,
    artworkUrl: null,
    isrc: null,
    sourceName: '',
  };
  info.title = reader.utf();
  info.author = reader.utf();
  info.length = reader.long();
  info.identifier = reader.utf();
  info.isStream = reader.byte() !== 0;
  if (version >= 2) info.uri = reader.nullableUtf();
  if (version >= 3) {
    info.artworkUrl = reader.nullableUtf();
    info.isrc = reader.nullableUtf();
  }
  info.sourceName = reader.utf();
  info.position = reader.long();
  info.isSeekable = !info.isStream;
  return info;
}

export function buildTrack(info, { pluginInfo = {}, userData = {} } = {}) {
  const normalized = {
    identifier: String(info.identifier ?? ''),
    isSeekable: info.isSeekable ?? !info.isStream,
    author: String(info.author ?? 'Unknown'),
    length: Math.max(0, Math.trunc(info.length ?? 0)),
    isStream: Boolean(info.isStream),
    position: Math.max(0, Math.trunc(info.position ?? 0)),
    title: String(info.title ?? 'Unknown'),
    uri: info.uri ?? null,
    artworkUrl: info.artworkUrl ?? null,
    isrc: info.isrc ?? null,
    sourceName: String(info.sourceName ?? 'unknown'),
  };
  return { encoded: encodeTrack(normalized), info: normalized, pluginInfo, userData };
}
