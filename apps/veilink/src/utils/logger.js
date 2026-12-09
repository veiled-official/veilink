import { inspect } from 'node:util';
import { LogFile } from './logFile.js';
import { redactText } from './redact.js';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };
const COLORS = { debug: '\x1b[35m', info: '\x1b[32m', warn: '\x1b[33m', error: '\x1b[31m' };
const RESET = '\x1b[0m';
export const DEBUG_CATEGORIES = ['request', 'session', 'player', 'filters', 'sources', 'voice', 'relay', 'stats', 'server'];

const state = { threshold: LEVELS.info, level: 'info', debug: {}, color: Boolean(process.stdout.isTTY), redact: true, file: null };

export function setLogLevel(level) {
  state.level = LEVELS[level] ? level : 'info';
  state.threshold = LEVELS[state.level];
}

export function configureLogger(logging = {}) {
  setLogLevel(logging.level);
  state.debug = { ...(logging.debug ?? {}) };
  state.redact = logging.redact !== false;
  if (typeof logging.color === 'boolean') state.color = logging.color && Boolean(process.stdout.isTTY);
  state.file?.close();
  state.file = logging.file?.enabled ? new LogFile({ path: logging.file.path }) : null;
}

export function closeLogger() {
  state.file?.close();
  state.file = null;
}

export function debugEnabled(scope) {
  if (state.threshold > LEVELS.debug) return false;
  const value = state.debug[String(scope).toLowerCase()];
  return state.debug.all ? value !== false : value === true;
}

export function enabledDebugCategories() {
  return DEBUG_CATEGORIES.filter((category) => debugEnabled(category));
}

export function logger(level, scope, message, extra) {
  const rank = LEVELS[level] ?? LEVELS.info;
  if (rank < state.threshold) return;
  if (level === 'debug' && !debugEnabled(scope)) return;
  let text = typeof message === 'function' ? message() : String(message);
  if (extra !== undefined) text += ` ${typeof extra === 'string' ? extra : inspect(extra, { depth: 4, breakLength: Infinity })}`;
  if (state.redact) text = redactText(text);
  const label = level.toUpperCase().padEnd(5);
  const stamp = new Date().toISOString();
  state.file?.write(`${stamp} [${label}] [${scope}] ${text}`);
  const shown = state.color ? `${stamp} ${COLORS[level] ?? ''}[${label}]${RESET} \x1b[36m[${scope}]${RESET} ${text}` : `${stamp} [${label}] [${scope}] ${text}`;
  const write = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
  write(shown);
}
