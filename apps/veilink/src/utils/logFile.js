import { createWriteStream, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

export class LogFile {
  constructor({ path = 'logs', prefix = 'veilink' } = {}) {
    this.directory = resolve(path);
    this.prefix = prefix;
    this.day = null;
    this.stream = null;
    mkdirSync(this.directory, { recursive: true });
  }

  write(line) {
    const day = new Date().toISOString().slice(0, 10);
    if (day !== this.day) {
      this.stream?.end();
      this.day = day;
      this.stream = createWriteStream(join(this.directory, `${this.prefix}-${day}.log`), { flags: 'a' });
      this.stream.on('error', () => {});
    }
    this.stream.write(`${line}\n`);
  }

  close() {
    this.stream?.end();
    this.stream = null;
    this.day = null;
  }
}
