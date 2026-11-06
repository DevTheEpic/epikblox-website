import {applyNewPagePresentation} from './site-presentation.js';
import {newClientURL} from './new-client-paths.js';
import {networkKey,TRUSTED_NETWORK_KEY} from './network-bans.js';
import {removeRetiredUIOption} from './site-routing.js';

import {isSitePagePath,pageURL} from '../epikblox-blank/public/new/page-paths.js';
export {isSitePagePath,pageURL} from '../epikblox-blank/public/new/page-paths.js';

function rewriteTagAttribute(tag, attribute, map) {
  const pattern = new RegExp('(\\s'+attribute+'\\s*=\\s*)(["\\\'])([\\s\\S]*?)\\2', 'i');
  return tag.replace(pattern, (whole, prefix, quote, value) => prefix+quote+map(value)+quote);
}

export function transformNewPageHTML(html, {route = 'new/page/index.html', navbar = ''} = {}) {
  // New UI pages never load trailer/video embeds, including dynamic companions.
  let result = removeRetiredUIOption(html).replace(/<video\b[^>]*>[\s\S]*?<\/video\s*>/gi,'')
    .replace(/<iframe\b(?=[^>]*(?:youtube|youtu\.be|vimeo|epik-trailer))[^>]*>[\s\S]*?<\/iframe\s*>/gi,'');
  if (navbar) {
    result = result.replace(/<header\b(?=[^>]*\bid=["']site-header["'])[^>]*>[\s\S]*?<\/header\s*>/i, () => navbar);
    result = result.replace(/<div\b(?=[^>]*\bid=["']shared-header["'])[^>]*>\s*(?:<a\b[^>]*>[\s\S]*?<\/a>\s*)?<\/div\s*>/i, () => navbar);
  }
  if (route !== 'new/index.html') result = applyNewPagePresentation(result, route);
  // Skip comments and complete raw-text elements; never rewrite apparent tags
  // inside a script's string or inline data.
  return result.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>|<style\b[^>]*>[\s\S]*?<\/style\s*>|<(?:a|form)\b[^>]*>/gi, tag => {
    if (/^<a\b/i.test(tag)) return rewriteTagAttribute(tag, 'href', pageURL);
    if (/^<form\b/i.test(tag)) return rewriteTagAttribute(tag, 'action', pageURL);
    if (/^<script\b/i.test(tag)) return rewriteTagAttribute(tag, 'src', newClientURL);
    return tag;
  });
}

function routeFor(path) {
  const clean = path.replace(/^\//, '').replace(/\/$/, '');
  return 'new/'+(clean.endsWith('.html') ? clean : clean+'/index.html');
}

function redirectedPage(location, origin) {
  if (!location || /[\\\s\u0000-\u001f]/.test(location)) return location;
  try {
    const target = new URL(location, origin);
    if (target.origin !== origin) return location;
    const original = target.pathname+target.search+target.hash;
    const scoped = pageURL(original);
    return scoped === original ? location : scoped;
  } catch { return location; }
}

function privateAssetPath(path) {
  return /^\/(?:build|create)\/.+\.(?:js|css|wasm|png|svg|webp)$/.test(path);
}

function preferredTemplatePath(path) {
  const canonical=path.replace(/\/$/,'');
  if (new Set(['/catalog','/character','/games','/login','/signup','/friends','/members','/download']).has(canonical)) return '/new'+canonical+'/';
  return /^\/users\/[1-9][0-9]{0,14}$/.test(canonical) ? '/new/users/' : null;
}

function remappedRequest(request, url, headers, method) {
  // Workers' supported clone pattern retains Request metadata. Set cf
  // explicitly as well; network authorization below is independently bound to
  // the original runtime request rather than a browser forwarding header.
  return new Request(url, new Request(request, {
    headers,
    ...(request.cf ? {cf:request.cf} : {}),
    ...(method ? {method,body:null} : {})
  }));
}

async function trustedBindings(request, env) {
  return {...env,[TRUSTED_NETWORK_KEY]:await networkKey(request,env)};
}

async function protectedNewHome(request, env, context, fetchOriginal) {
  if (!['GET','HEAD'].includes(request.method)) return new Response(null,{status:405,headers:{Allow:'GET, HEAD','Cache-Control':'no-store'}});
  const originalURL=new URL('/api/me',request.url);
  const headers=new Headers(request.headers);headers.set('Accept','application/json');
  headers.delete('If-None-Match');headers.delete('If-Modified-Since');headers.delete('Range');headers.delete('If-Range');
  let session,check;
  try {
    check=await fetchOriginal(remappedRequest(request,originalURL,headers,'GET'),await trustedBindings(request,env),context);
    session=await check.json();
  } catch {}
  if(check?.status===403&&session?.banned===true)return new Response(null,{status:303,headers:{Location:'/new/banned','Cache-Control':'no-store'}});
  if(check?.ok&&session?.loggedIn===false)return new Response(null,{status:303,headers:{Location:'/new/login','Cache-Control':'no-store'}});
  if(!check?.ok||session?.loggedIn!==true)return new Response(request.method==='HEAD'?null:'Your account could not be checked. Please retry.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','Retry-After':'5'}});
  const home=await env.ASSETS.fetch(request);
  const outputHeaders=new Headers(home.headers);outputHeaders.set('Cache-Control','private, no-store');outputHeaders.set('X-Robots-Tag','noindex, nofollow');
  return new Response(request.method==='HEAD'?null:home.body,{status:home.status,statusText:home.statusText,headers:outputHeaders});
}

export async function handleNewPageRequest(request, env, context, fetchOriginal) {
  const url = new URL(request.url);
  let privateRoute = url.pathname;
  // Match the existing Build decoder before any public asset lookup, including
  // encoded separators/letters, so alternate spellings do not expose clones.
  try { for (let i=0;i<3&&privateRoute.includes('%');i++) privateRoute=decodeURIComponent(privateRoute); } catch { privateRoute=''; }
  privateRoute=privateRoute.replace(/\/+/g,'/');
  if (/^\/new(?:\/|\/index\.html)?$/.test(privateRoute)) return protectedNewHome(request,env,context,fetchOriginal);
  if (/^\/new\/(?:forums(?:\.html)?|epikclub|epicclubtesting\.html|bonus)(?:\/|\/index\.html)?$/.test(privateRoute)) {
    return new Response(null,{status:308,headers:{Location:'/new/bobux'+url.search,'Cache-Control':'no-store'}});
  }
  // Bobux exists only in the experiment; there is no original /bobux route.
  if (/^\/new\/bobux(?:\/|\/index\.html)?$/.test(privateRoute)) return null;
  const privateTree = /^\/new\/(?:build|create)(?:\/|$)/i.test(privateRoute);
  if (!url.pathname.startsWith('/new/') && !privateTree) return null;
  let originalPath = (privateTree ? privateRoute : url.pathname).slice(4);
  if (/^\/home(?:\/|\/index\.html)?$/.test(originalPath)) {
    return new Response(null, {status: 308, headers: {Location: '/new/'+url.search, 'Cache-Control': 'no-store'}});
  }
  if (!isSitePagePath(originalPath) && !privateTree) return null;
  // Disk-style aliases must reach the same dynamic route guards. In
  // particular, /users/:id/index.html cannot fall through to a static page
  // instead of the original profile visibility lookup.
  if (isSitePagePath(originalPath) && originalPath.endsWith('/index.html')) {
    originalPath=originalPath.slice(0,-'/index.html'.length);
  }

  const mapped = new URL(request.url); mapped.pathname = originalPath;
  const headers = new Headers(request.headers);
  // Validators for the old representation cannot produce a 304 for a newly
  // themed document. Private non-HTML assets keep their range semantics.
  headers.delete('If-None-Match'); headers.delete('If-Modified-Since');
  if (!privateAssetPath(originalPath)) {
    headers.delete('If-Range'); headers.delete('Range');
  }
  const original = remappedRequest(request,mapped,headers);
  const response = await fetchOriginal(original, await trustedBindings(request,env), context);
  const outputHeaders = new Headers(response.headers);
  if(/(?:^|;\s*)epik_ui=/.test(request.headers.get('Cookie')||''))outputHeaders.append('Set-Cookie','epik_ui=; Path=/; Max-Age=0; Secure; SameSite=Lax');
  if (outputHeaders.has('Location')) outputHeaders.set('Location', redirectedPage(outputHeaders.get('Location'), url.origin));

  // Private cloned modules use the original Build/Create authorization first.
  // A denied original asset can never fall through to a public clone.
  if (privateAssetPath(originalPath) && response.ok) {
    const replacement = await env.ASSETS.fetch(request);
    if ((replacement.ok || replacement.status === 304 || replacement.status === 416) && !replacement.headers.get('Content-Type')?.includes('text/html')) {
      const replacementHeaders = new Headers(replacement.headers);
      for (const name of ['Cache-Control','X-Content-Type-Options','X-Robots-Tag','Content-Security-Policy']) {
        if (response.headers.has(name)) replacementHeaders.set(name,response.headers.get(name));
      }
      await response.body?.cancel().catch(()=>{});
      return new Response(request.method === 'HEAD' ? null : replacement.body, {status: replacement.status, headers: replacementHeaders});
    }
    await replacement.body?.cancel().catch(()=>{});
  }

  if (!/\btext\/html\b/i.test(response.headers.get('Content-Type') || '')) {
    return new Response(request.method === 'HEAD' ? null : response.body, {status: response.status, statusText: response.statusText, headers: outputHeaders});
  }
  outputHeaders.delete('Content-Length'); outputHeaders.delete('Content-Encoding'); outputHeaders.delete('ETag'); outputHeaders.delete('Last-Modified');
  outputHeaders.set('Cache-Control','private, no-store');
  outputHeaders.set('X-Robots-Tag','noindex, nofollow');
  if (request.method === 'HEAD') return new Response(null, {status: response.status, statusText: response.statusText, headers: outputHeaders});

  let navbar = '',html;
  const preferred=preferredTemplatePath(originalPath);
  if (response.status===200&&request.method==='GET'&&preferred) {
    // A template only replaces an already-authorized, visible original page.
    // It can never turn an original denial, ban or redirect into success.
    const target=new URL(preferred,url);target.search=url.search;
    const template=await env.ASSETS.fetch(new Request(target,{method:'GET',headers}));
    if(template.status===200&&/\btext\/html\b/i.test(template.headers.get('Content-Type')||'')) {
      await response.body?.cancel().catch(()=>{});html=await template.text();
    } else await template.body?.cancel().catch(()=>{});
  }
  if(html===undefined)html=await response.text();
  if (/\bid=["'](?:site-header|shared-header)["']/.test(html)) {
    const navigation = await env.ASSETS.fetch(new Request(new URL('/new/navbar.html', url), {method:'GET'}));
    if (navigation.ok) navbar = await navigation.text();
    else await navigation.body?.cancel().catch(()=>{});
  }
  return new Response(transformNewPageHTML(html,{route:routeFor(originalPath),navbar}), {status:response.status,statusText:response.statusText,headers:outputHeaders});
}
