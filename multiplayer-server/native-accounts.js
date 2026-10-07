import {readFile, realpath, stat} from 'node:fs/promises';
import {dirname, extname, isAbsolute, relative, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import worker from './accounts/worker.js';
import {createDatabase} from './accounts/database.js';

export const DEFAULT_PUBLIC_ORIGIN = 'https://epikblox-website.onrender.com';
const MAX_BODY = 65536;
const cors = {'Access-Control-Allow-Origin':'*', 'Cache-Control':'no-store'};
const mime = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.mjs':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.json':'application/json; charset=utf-8',
  '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp',
  '.svg':'image/svg+xml', '.ico':'image/x-icon', '.glb':'model/gltf-binary',
  '.gltf':'model/gltf+json', '.wasm':'application/wasm', '.wav':'audio/wav',
  '.mp3':'audio/mpeg', '.ogg':'audio/ogg', '.woff2':'font/woff2', '.ttf':'font/ttf'
};

export function canonicalOrigin(value = DEFAULT_PUBLIC_ORIGIN) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('PUBLIC_ORIGIN must be a single HTTPS origin.');
  }
  return url.origin;
}

function inside(root, file) {
  const child = relative(root, file);
  return child !== '..' && !child.startsWith('..' + sep) && !isAbsolute(child);
}

function staticAssets(directory) {
  const root = resolve(directory);
  return {async fetch(request) {
    if (!['GET','HEAD'].includes(request.method)) {
      return new Response('Method not allowed', {status:405, headers:{Allow:'GET, HEAD'}});
    }
    let pathname;
    try { pathname = decodeURIComponent(new URL(request.url).pathname); }
    catch { return new Response('Invalid path', {status:400}); }
    if (pathname.includes('\0') || pathname.includes('\\') || pathname.split('/').some(part => part.startsWith('.'))) {
      return new Response('Not found', {status:404});
    }
    const requested = resolve(root, '.' + pathname);
    if (!inside(root, requested)) return new Response('Not found', {status:404});
    const candidates = [requested, resolve(requested, 'index.html')];
    if (!extname(requested)) candidates.push(requested + '.html');
    for (const candidate of candidates) {
      try {
        const [actualRoot, actualFile] = await Promise.all([realpath(root), realpath(candidate)]);
        if (!inside(actualRoot, actualFile) || !(await stat(actualFile)).isFile()) continue;
        const body = await readFile(actualFile);
        const headers = {'Content-Type':mime[extname(actualFile).toLowerCase()] || 'application/octet-stream',
          'X-Content-Type-Options':'nosniff', 'Cache-Control':'no-cache'};
        return new Response(request.method === 'HEAD' ? null : body, {headers});
      } catch (error) {
        if (!['ENOENT','ENOTDIR'].includes(error.code)) throw error;
      }
    }
    return new Response('Not found', {status:404});
  }};
}

export function createNativeApp({env = process.env, publicDir = resolve(dirname(fileURLToPath(import.meta.url)), 'public'), useDatabase} = {}) {
  const origin = canonicalOrigin(env.PUBLIC_ORIGIN);
  const database = useDatabase || (env.MONGODB_URI ? createDatabase(env.MONGODB_URI) : undefined);
  const accountEnv = {
    MONGODB_URI: env.MONGODB_URI,
    ALPHA_KEY_SHA256: env.ALPHA_KEY_SHA256,
    MULTIPLAYER_SECRET: env.MULTIPLAYER_SECRET,
    MULTIPLAYER_URL: env.MULTIPLAYER_URL || origin.replace(/^https:/, 'wss:') + '/',
    DATABASE_CONFIGURED: Boolean(database),
    USE_DATABASE: database,
    ASSETS: staticAssets(publicDir)
  };
  const app = async request => {
    const url = new URL(request.url);
    if (url.origin !== origin) return new Response('Invalid origin', {status:400});
    if (url.pathname === '/api/portable' && request.method === 'GET') {
      return Response.json({ok:true, version:1, authentication:'bearer', backend:'render-mongodb',
        databaseConfigured:Boolean(database)}, {headers:cors});
    }
    return worker.fetch(request, accountEnv);
  };
  app.origin = origin;
  app.databaseConfigured = Boolean(database);
  app.close = async () => database?.close?.();
  return app;
}

// Translate Node HTTP into the existing web-standard handlers. No URL is ever
// fetched: all account dispatch stays in this process and then talks to MongoDB.
export function createNativeHttpHandler(options) {
  const app = createNativeApp(options);
  let active = 0;
  const handler = async (incoming, outgoing) => {
    let timer;
    const fail = (status, code, message) => {
      if (outgoing.destroyed || outgoing.writableEnded) return;
      if (outgoing.headersSent) {outgoing.destroy(); return;}
      outgoing.writeHead(status, {...cors, 'Content-Type':'application/json', 'X-Content-Type-Options':'nosniff'});
      outgoing.end(JSON.stringify({code, error:message}));
    };
    if (active >= 32) { incoming.resume(); fail(503, 'SERVER_BUSY', 'The account server is busy. Please try again.'); return; }
    active++;
    try {
      const url = new URL(incoming.url, app.origin);
      if (url.origin !== app.origin) {incoming.resume(); fail(400,'INVALID_PATH','Invalid request path.'); return;}
      if (Number(incoming.headers['content-length'] || 0) > MAX_BODY) {
        incoming.resume(); fail(413, 'REQUEST_TOO_LARGE', 'Request is too large.'); return;
      }
      const chunks = [];
      let bytes = 0;
      timer = setTimeout(() => {fail(408, 'REQUEST_TIMEOUT', 'Request took too long.'); incoming.destroy();}, 15000);
      for await (const chunk of incoming) {
        bytes += chunk.length;
        if (bytes > MAX_BODY) {fail(413,'REQUEST_TOO_LARGE','Request is too large.'); incoming.destroy(); return;}
        chunks.push(chunk);
      }
      clearTimeout(timer);
      const headers = new Headers();
      for (let i = 0; i < incoming.rawHeaders.length; i += 2) {
        const name = incoming.rawHeaders[i];
        if (!/^(?:host|connection|transfer-encoding)$/i.test(name)) headers.append(name,incoming.rawHeaders[i+1]);
      }
      const request = new Request(url, {method:incoming.method, headers,
        ...(['GET','HEAD'].includes(incoming.method) ? {} : {body:Buffer.concat(chunks)})});
      const result = await app(request);
      if (outgoing.destroyed || outgoing.writableEnded) return;
      const responseHeaders = Object.fromEntries(result.headers);
      const cookies = result.headers.getSetCookie();
      if (cookies.length) responseHeaders['set-cookie'] = cookies;
      const body = incoming.method === 'HEAD' ? undefined : Buffer.from(await result.arrayBuffer());
      outgoing.writeHead(result.status, responseHeaders);
      outgoing.end(body);
    } catch {
      fail(500, 'ACCOUNT_SERVER_ERROR', 'The account server could not complete this request.');
    } finally {clearTimeout(timer); active--;}
  };
  handler.app = app;
  return handler;
}
