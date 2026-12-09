import { readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PATH_VERSION } from '../constants.js';
import { readBody, sendErrorResponse, sendResponse } from '../utils/http.js';
import { logger } from '../utils/logger.js';
import { summarizeBody } from '../utils/redact.js';

const API_DIR = dirname(fileURLToPath(import.meta.url));

export function routePattern(fileBase) {
  const name = fileBase.toLowerCase();
  if (name === 'version') return { path: '/version' };
  if (!name.includes('.')) return { path: `/${PATH_VERSION}/${name}` };
  const body = name.split('.').map((part) => (part === 'id' ? '([A-Za-z0-9_-]+)' : part)).join('/');
  return { regex: new RegExp(`^/${PATH_VERSION}/${body}(?:/([A-Za-z0-9_-]+))?/?$`) };
}

export async function loadRoutes(directory = API_DIR) {
  const staticRoutes = new Map();
  const dynamicRoutes = [];
  const files = (await readdir(directory)).filter((file) => file.endsWith('.js') && file !== 'index.js');
  for (const file of files) {
    const module = (await import(pathToFileURL(join(directory, file)).href)).default;
    const route = { handler: module.handler, methods: module.methods ?? ['GET'] };
    const pattern = routePattern(file.replace(/\.js$/, ''));
    if (pattern.path) staticRoutes.set(pattern.path, route);
    else dynamicRoutes.push([pattern.regex, route]);
  }
  dynamicRoutes.sort((a, b) => b[0].source.length - a[0].source.length);
  return { staticRoutes, dynamicRoutes };
}

export function isAuthorized(header, password) {
  return typeof header === 'string' && (header === password || header === `Bearer ${password}`);
}

function readableQuery(search) {
  try {
    return decodeURIComponent(search.replace(/\+/g, ' '));
  } catch {
    return search;
  }
}

export function clientAddress(req) {
  const forwarded = req.headers['x-forwarded-for'];
  return (typeof forwarded === 'string' && forwarded.split(',')[0].trim()) || req.socket?.remoteAddress || 'unknown';
}

export function findRoute(routes, pathname) {
  const route = routes.staticRoutes.get(pathname);
  if (route) return { route, params: [] };
  for (const [regex, candidate] of routes.dynamicRoutes) {
    const match = pathname.match(regex);
    if (match) return { route: candidate, params: match.slice(1) };
  }
  return null;
}

export function createApiHandler(context, routes) {
  return async function handle(req, res) {
    const url = new URL(req.url, 'http://veilink.local');
    const path = url.pathname;
    const started = process.hrtime.bigint();
    const address = clientAddress(req);
    res.once('finish', () => {
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      const level = res.statusCode >= 500 ? 'warn' : 'debug';
      logger(level, 'Request', () => `${req.method} ${path}${readableQuery(url.search)} ${res.statusCode} in ${ms.toFixed(1)} ms from ${address}${req.body !== undefined ? ` body ${summarizeBody(req.body)}` : ''}`);
    });
    if (!isAuthorized(req.headers.authorization, context.config.server.password)) {
      logger('warn', 'Request', `Unauthorized ${req.method} ${path} from ${address}.`);
      return sendResponse(res, 'Unauthorized', 401);
    }
    const found = findRoute(routes, path);
    if (!found) return sendErrorResponse(res, 404, 'Not Found', 'Not Found', path);
    if (!found.route.methods.includes(req.method)) return sendErrorResponse(res, 405, 'Method Not Allowed', 'Method Not Allowed', path);
    try {
      req.body = req.method === 'GET' || req.method === 'DELETE' ? undefined : await readBody(req, context.config.server.maxBodySize);
    } catch (error) {
      return sendErrorResponse(res, error.status ?? 400, error.status === 413 ? 'Payload Too Large' : 'Bad Request', error.message, path);
    }
    const trace = url.searchParams.get('trace') === 'true';
    try {
      await found.route.handler({ context, req, res, url, params: found.params, trace });
    } catch (error) {
      logger('error', 'Request', `Unhandled error on ${req.method} ${path}: ${error.stack ?? error.message}`);
      sendErrorResponse(res, 500, 'Internal Server Error', error.message, path, trace);
    }
  };
}
