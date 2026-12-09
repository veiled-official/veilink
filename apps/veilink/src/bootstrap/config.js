import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import defaults from '../../config.default.js';

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function mergeConfig(base, override) {
  if (!isPlainObject(override)) return structuredClone(base);
  const out = structuredClone(base);
  for (const [key, value] of Object.entries(override)) {
    out[key] = isPlainObject(value) && isPlainObject(out[key]) ? mergeConfig(out[key], value) : value;
  }
  return out;
}

function applyDebugEnv(logging, value) {
  const names = value.split(',').map((name) => name.trim().toLowerCase()).filter(Boolean);
  if (names.includes('all')) logging.debug = { all: true };
  else logging.debug = Object.fromEntries([...Object.keys(logging.debug ?? {}).map((key) => [key, false]), ...names.map((name) => [name, true])]);
  logging.level = 'debug';
}

function applyEnv(config, env) {
  if (env.VEILINK_PASSWORD) config.server.password = env.VEILINK_PASSWORD;
  if (env.VEILINK_PORT) config.server.port = Number(env.VEILINK_PORT);
  if (env.VEILINK_HOST) config.server.host = env.VEILINK_HOST;
  if (env.VEILINK_LOG_LEVEL) config.logging.level = env.VEILINK_LOG_LEVEL;
  if (env.VEILINK_LOG_DEBUG) applyDebugEnv(config.logging, env.VEILINK_LOG_DEBUG);
  const cookies = env.VEILINK_YTDLP_COOKIES || env.YTDLP_COOKIES;
  if (cookies) config.ytdlp = { ...config.ytdlp, cookies };
  if (env.VEILINK_LOG_FILE) config.logging.file = { ...config.logging.file, enabled: true, path: env.VEILINK_LOG_FILE };
  return config;
}

export async function loadConfig({ cwd = process.cwd(), env = process.env, path } = {}) {
  const target = resolve(cwd, path ?? env.VEILINK_CONFIG ?? 'config.js');
  let user = {};
  if (existsSync(target)) {
    const module = await import(pathToFileURL(target).href);
    user = module.default ?? module.config ?? {};
  }
  return applyEnv(mergeConfig(defaults, user), env);
}

export function defaultConfig(overrides = {}) {
  return mergeConfig(defaults, overrides);
}
