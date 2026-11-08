import {tempOriginalPath,tempURL,tempClientURL} from './temp-paths.js';
import {transformTempClient} from './temp-client.js';
import {classicCSS,classicHeader,classicNavigation} from './temp-assets.js';
const navigationScripts=/^\/(?:new\/)?(?:shared-header|theme|navigation-context|site-navigation130)\.js$/;
function attr(tag,key,map){return tag.replace(new RegExp('(\\s'+key+'\\s*=\\s*)(["\'])([\\s\\S]*?)\\2','i'),(all,prefix,q,value)=>prefix+q+map(value)+q);}
export function transformTempHTML(html,base){
 let result=html.replace(/<header\b(?=[^>]*\bid=["']site-header["'])[^>]*>[\s\S]*?<\/header\s*>/i,classicHeader)
 .replace(/<div\b(?=[^>]*\bid=["']shared-header["'])[^>]*>\s*<\/div\s*>/i,classicHeader);
 if(!result.includes('id="temp-header"'))result=result.replace(/<body\b[^>]*>/i,tag=>tag+classicHeader);
 result=result.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>|<style\b[^>]*>[\s\S]*?<\/style\s*>|<(?:a|form|link|button|input)\b[^>]*>/gi,tag=>{
  if(/^<(?:button|input)\b/i.test(tag))return attr(tag,'formaction',value=>tempURL(value,base));
  if(/^<(?:a|form)\b/i.test(tag))return attr(tag,/^<form/i.test(tag)?'action':'href',value=>tempURL(value,base));
  if(/^<script\b/i.test(tag)){
   const src=/\bsrc\s*=\s*(["'])(.*?)\1/i.exec(tag)?.[2];
   if(src){try{if(navigationScripts.test(new URL(src,base).pathname))return '';}catch{}const mapped=tempClientURL(src,base);return attr(mapped===src?tag:tag.replace(/\s+integrity\s*=\s*(["'])(.*?)\1/gi,''),'src',()=>mapped);}
   if(/\btype\s*=\s*["']importmap["']/i.test(tag)){return tag.replace(/^(<script\b[^>]*>)([\s\S]*)(<\/script\s*>)$/i,(_,open,json,close)=>{try{const data=JSON.parse(json);const remap=entries=>Object.fromEntries(Object.entries(entries).map(([k,v])=>[k,typeof v==='string'?tempClientURL(v,base):v]));if(data.imports)data.imports=remap(data.imports);if(data.scopes)data.scopes=Object.fromEntries(Object.entries(data.scopes).map(([k,v])=>{const u=new URL(k,base);return [u.origin===new URL(base).origin?'/temp/_client'+u.pathname:k,remap(v)];}));return open+JSON.stringify(data).replaceAll('<','\\u003c')+close;}catch{return open+json+close;}});}
   if(/\btype\s*=\s*["'](?:application\/ld\+json|application\/json)["']/i.test(tag))return tag;
   return tag.replace(/^(<script\b[^>]*>)([\s\S]*)(<\/script\s*>)$/i,(_,open,code,close)=>open+transformTempClient(code,base)+close);
  }
  if(/^<link\b/i.test(tag)&&/\brel=["']canonical["']/i.test(tag))return attr(tag,'href',value=>tempURL(value,base));
  return tag;
 });
 result=result.replace(/<body\b/i,'<body data-temp-classic');
 // Bootstrap precedes every page script; the final stylesheet wins over the
 // existing page-specific layout without discarding form/dialog behavior CSS.
 result=result.replace(/<head\b[^>]*>/i,tag=>tag+'<script src="/temp/_navigation.js"></script>');
 return result.replace(/<\/head\s*>/i,'<link rel="stylesheet" href="/temp/_style.css"></head>');
}
function remap(request,url){const headers=new Headers(request.headers);for(const name of ['If-None-Match','If-Modified-Since','Range','If-Range'])headers.delete(name);return new Request(url,new Request(request,{headers,...(request.cf?{cf:request.cf}:{})}));}
function headersFor(response){const headers=new Headers(response.headers);for(const name of ['Content-Length','Content-Encoding','ETag','Last-Modified'])headers.delete(name);headers.set('Cache-Control','private, no-store');headers.set('X-Robots-Tag','noindex, nofollow');return headers;}
export function classicTempPages(previous){return {...previous,async fetch(request,env,ctx){
 const url=new URL(request.url),path=url.pathname;
 if(path!=='/temp'&&!path.startsWith('/temp/'))return previous.fetch(request,env,ctx);
 const read=['GET','HEAD'].includes(request.method);
 if(path==='/temp/_style.css'||path==='/temp/_navigation.js'){
  if(!read)return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
  return new Response(request.method==='HEAD'?null:path.endsWith('.css')?classicCSS:classicNavigation,{headers:{'Content-Type':path.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'}});
 }
 const client=path.startsWith('/temp/_client/')?path.slice('/temp/_client'.length):null;
 const original=client||tempOriginalPath(path);
 if(!original||client&&(!read||!client.endsWith('.js')||/[\\%]/.test(client)||client.includes('//')||client.startsWith('/temp/'))){return new Response(request.method==='HEAD'?null:'Page not found.',{status:404,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});}
 const target=new URL(url);target.pathname=original;
 // The deployed public download page intentionally bypasses the worker and
 // uses the pinned ASSETS override. Use that same page, not an older /new copy.
 const download=original==='/download'&&read&&env?.ASSETS;
 if(download)target.pathname='/download/';
 const response=await (download?env.ASSETS.fetch(remap(request,target)):previous.fetch(remap(request,target),env,ctx));
 const headers=headersFor(response),location=headers.get('Location');
 if(location)headers.set('Location',tempURL(location,target.href));
 if(request.method==='HEAD')return new Response(null,{status:response.status,statusText:response.statusText,headers});
 const type=headers.get('Content-Type')||'';
 if(client){
  if(response.ok&&/(?:javascript|ecmascript)/i.test(type))return new Response(transformTempClient(await response.text(),target.href),{status:response.status,statusText:response.statusText,headers});
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
 }
 if(/\btext\/html\b/i.test(type))return new Response(transformTempHTML(await response.text(),target.href),{status:response.status,statusText:response.statusText,headers});
 return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}};}
