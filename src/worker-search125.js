import worker, {EpikApi as PreviousApi} from './worker-header124.js';
import {search125} from './search125.bundle.js';

export function searchPageHTML125(html) {
  html = html.replace(/src=["']\/search115\.js(?:\?[^"']*)?["']/g, 'src="/new/search125.js"');
  html = html.replace(/<form\b[^>]*\bid=["']navbar-universal-search["'][^>]*>/gi, tag => tag.replace(/\baction=["'][^"']*["']/i, 'action="/new/search/"'));
  if (!html.includes('href="/new/search125.css"')) html = html.replace('</head>', '<link rel="stylesheet" href="/new/search125.css"></head>');
  return html;
}

export class EpikApi extends PreviousApi {
  async fetch(request) {
    if (new URL(request.url).pathname === '/api/search') return search125(request, callback => this.database.use(callback));
    return super.fetch(request);
  }
}

export default {...worker, async fetch(request, env, ctx) {
  const path = new URL(request.url).pathname;
  if (path === '/api/search') {
    if (request.method !== 'GET') return new Response(null, {status: 405, headers: {Allow: 'GET'}});
    try { return await env.API_BACKEND.get(env.API_BACKEND.idFromName('epikblox-api-' + (env.CF_VERSION_METADATA?.id || 'request-v3'))).fetch(request); }
    catch { return Response.json({error: 'Search is temporarily unavailable. Please try again.'}, {status: 503, headers: {'Cache-Control': 'no-store'}}); }
  }
  const response = await worker.fetch(request, env, ctx);
  if (request.method !== 'GET' || !response.headers.get('Content-Type')?.includes('text/html')) return response;
  const headers = new Headers(response.headers);
  for (const key of ['Content-Length', 'Content-Encoding', 'ETag']) headers.delete(key);
  return new Response(searchPageHTML125(await response.text()), {status: response.status, statusText: response.statusText, headers});
}};
