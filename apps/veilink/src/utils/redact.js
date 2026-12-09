const TOKEN_PATTERN = /\b([A-Za-z0-9_-]{6,})\.([A-Za-z0-9_-]{16,})\b/g;
const BEARER_PATTERN = /\b(Bearer)\s+[^\s"',]+/g;
const SECRET_KEYS = new Set(['token', 'password', 'authorization', 'secret']);

export function maskSecret(value) {
  if (typeof value !== 'string' || !value) return '';
  return `${value.slice(0, 4)}***`;
}

export function redactText(text) {
  return String(text).replace(BEARER_PATTERN, (_, kind) => `${kind} ***`).replace(TOKEN_PATTERN, (_, id) => `${id}.***`);
}

export function redactValue(value, depth = 0) {
  if (depth > 6 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => redactValue(item, depth + 1));
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    out[key] = SECRET_KEYS.has(key.toLowerCase()) && typeof item === 'string' ? maskSecret(item) : redactValue(item, depth + 1);
  }
  return out;
}

export function summarizeBody(body, limit = 500) {
  if (body === undefined || body === null || body === '') return '';
  const text = JSON.stringify(redactValue(body));
  return text.length > limit ? `${text.slice(0, limit)}...` : text;
}
