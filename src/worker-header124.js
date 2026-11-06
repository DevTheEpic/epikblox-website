import worker from './worker-client122.js';
import {header124HTML} from './header124.js';
export {EpikApi} from './worker-client122.js';
export default {...worker, async fetch(request, env, ctx) {
  const response = await worker.fetch(request, env, ctx);
  if (request.method !== 'GET' || !response.headers.get('Content-Type')?.includes('text/html')) return response;
  const headers = new Headers(response.headers);
  for (const key of ['Content-Length', 'Content-Encoding', 'ETag']) headers.delete(key);
  return new Response(header124HTML(await response.text()), {status: response.status, statusText: response.statusText, headers});
}};
