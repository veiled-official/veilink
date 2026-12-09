import { randomBytes } from 'node:crypto';

export function generateRandomLetters(length) {
  return Array.from(randomBytes(length), (byte) => {
    const value = byte % 52;
    return String.fromCharCode(value + (value < 26 ? 65 : 71));
  }).join('');
}

export function parseClient(header) {
  if (typeof header !== 'string' || !header.trim()) return null;
  const match = header.trim().match(/^([^/\s]+)(?:\/(\S+))?/);
  if (!match) return null;
  return { name: match[1], version: match[2] ?? null };
}

export function isValidUserId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}
