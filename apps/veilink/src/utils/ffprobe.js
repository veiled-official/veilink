import { runProcess } from './childProcess.js';

export async function probe(target, { binary = 'ffprobe', run = runProcess } = {}) {
  const output = await run(binary, ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', target], { timeoutMs: 15000 });
  const data = JSON.parse(output);
  const format = data.format ?? {};
  const tags = Object.fromEntries(Object.entries(format.tags ?? {}).map(([key, value]) => [key.toLowerCase(), value]));
  const hasAudio = (data.streams ?? []).some((stream) => stream.codec_type === 'audio');
  const duration = Number(format.duration);
  return { hasAudio, durationMs: Number.isFinite(duration) ? Math.round(duration * 1000) : null, title: tags.title ?? null, artist: tags.artist ?? tags.album_artist ?? null };
}
