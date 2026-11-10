import {siteAppearanceHTML} from './site-appearance.js';
import {canonicalPagePath130,pageURL130} from '../epikblox-blank/public/site-paths130.js';
export {canonicalPagePath130,pageURL130};

export function cleanPageHTML130(html,origin){
 return html.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>|<style\b[^>]*>[\s\S]*?<\/style\s*>|<(?:a|form|link)\b[^>]*>/gi,tag=>{
  if(/^<(?:a|form)\b/i.test(tag)){
   const attr=/^<form/i.test(tag)?'action':'href';
   return tag.replace(new RegExp('(\\s'+attr+'\\s*=\\s*)(["\'])([\\s\\S]*?)\\2','i'),(all,prefix,q,url)=>prefix+q+pageURL130(url,origin)+q);
  }
  if(/^<script\b/i.test(tag))return tag.replace(/(\bsrc\s*=\s*)(["'])\/new\/navigation-context\.js(?:\?[^"']*)?\2/i,'$1$2/site-navigation130.js$2').replace(/(\bsrc\s*=\s*)(["'])\/new\/client\/pages\/profile\.js(?:\?[^"']*)?\2/i,'$1$2/new/client/pages/profile-song-page.js$2');
  if(/^<link\b/i.test(tag)&&/\brel=["']canonical["']/i.test(tag))return tag.replace(/(\bhref\s*=\s*)(["'])(.*?)\2/i,(all,prefix,q,url)=>prefix+q+pageURL130(url,origin)+q);
  return tag;
 });
}

const mimeByExtension={js:'text/javascript',mjs:'text/javascript',css:'text/css',json:'application/json',svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',ico:'image/x-icon',wav:'audio/wav',mp3:'audio/mpeg',woff:'font/woff',woff2:'font/woff2',ttf:'font/ttf',otf:'font/otf',wasm:'application/wasm',glb:'model/gltf-binary'};

export function repairContentType130(pathname,response){
 if(response.status!==200)return null;
 const current=(response.headers.get('Content-Type')||'').toLowerCase();
 if(current&&!current.startsWith('application/octet-stream'))return null;
 const extension=/\.([a-z0-9]+)$/i.exec(pathname)?.[1]?.toLowerCase();
 return mimeByExtension[extension]||null;
}

export function cleanRoutes130(previous){
 return {...previous,async fetch(request,env,ctx){
  const url=new URL(request.url),canonical=canonicalPagePath130(url.pathname);
  if(canonical&&url.pathname!==canonical)return new Response(null,{status:308,headers:{Location:canonical+url.search,'Cache-Control':'private, no-store'}});
  let forwarded=request;
  if(canonical){
   const target=new URL(request.url);
   // Community pages have a server-validated canonical slug without a slash;
   // static templates need their directory slash for the ASSETS binding.
   const dynamicGame=/^\/games\/(?:[1-9][0-9]*(?:\/|$)|community\/)/.test(canonical);
   target.pathname=canonical==='/home'?'/new/':'/new'+canonical+(['GET','HEAD'].includes(request.method)&&!dynamicGame?'/':'');
   forwarded=new Request(target,new Request(request,{...(request.cf?{cf:request.cf}:{})}));
  }
  const helpPage=canonical==='/help'||canonical?.startsWith('/help/');
  if(helpPage&&!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
  const response=helpPage&&env?.ASSETS ? await env.ASSETS.fetch(forwarded) : await previous.fetch(forwarded,env,ctx);
  const repairedType=repairContentType130(url.pathname,response);
  if(repairedType){
   const repairedHeaders=new Headers(response.headers);
   repairedHeaders.set('Content-Type',repairedType);
   return new Response(request.method==='HEAD'?null:response.body,{status:response.status,statusText:response.statusText,headers:repairedHeaders});
  }
  const location=response.headers.get('Location'),isHTML=/\btext\/html\b/i.test(response.headers.get('Content-Type')||'');
  if(!location&&!isHTML)return response;
  const headers=new Headers(response.headers);
  if(location)headers.set('Location',pageURL130(location,url.origin));
  if(isHTML&&request.method!=='HEAD'){
   for(const key of ['Content-Length','Content-Encoding','ETag','Last-Modified'])headers.delete(key);
   headers.set('Cache-Control','private, no-store');
   const page=cleanPageHTML130(await response.text(),url.origin);
   const siteDocument=!/^\/(?:api|native|native-desktop|native-preview|client-ui|app-bridge)(?:\/|$)/i.test(url.pathname);
   return new Response(siteDocument?siteAppearanceHTML(page,canonical):page,{status:response.status,statusText:response.statusText,headers});
  }
  return new Response(request.method==='HEAD'?null:response.body,{status:response.status,statusText:response.statusText,headers});
 }};
}
