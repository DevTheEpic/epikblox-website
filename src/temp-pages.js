import {siteAppearanceHTML,navigationVersion} from './site-appearance.js';
import {canScopeScript,classicLogoPath,classicScriptPath,isBrandImage,resourceURL,tempOriginalPath,tempURL,tempClientURL} from './temp-paths.js';
import {transformTempClient} from './temp-client.js';
import {classicCSS,classicHeader} from './temp-assets.js';
import {canonicalPagePath130} from '../epikblox-blank/public/site-paths130.js';

const navigationScripts=/^\/(?:new\/)?(?:shared-header|theme|navigation-context|site-navigation130|header124)\.js$/;
const attributePattern=key=>new RegExp('(\\s'+key+'\\s*=\\s*)(?:"([^"]*)"|\\x27([^\\x27]*)\\x27|([^\\s>]+))','i');
function getAttr(tag,key) {
  const match=attributePattern(key).exec(tag);
  return match ? match[2]??match[3]??match[4] : null;
}
function attr(tag,key,map) {
  return tag.replace(attributePattern(key),(whole,prefix,double,single,bare)=>{
    const old=double??single??bare, next=map(old);
    return old===next ? whole : prefix+'"'+next.replaceAll('"','&quot;')+'"';
  });
}
function brandedImage(tag,base) {
  const src=getAttr(tag,'src'), firstCandidate=getAttr(tag,'srcset')?.trim().split(/[\s,]/)[0];
  if(!isBrandImage(src,base) && !isBrandImage(firstCandidate,base)) return tag;
  if(/^<source\b/i.test(tag)) return attr(tag,'srcset',()=>classicLogoPath);
  let result=tag.replace(attributePattern('srcset'),'');
  result=src===null ? result.replace(/^<img\b/i,'<img src="'+classicLogoPath+'"') : attr(result,'src',()=>classicLogoPath);
  result=getAttr(result,'alt')===null ? result.replace(/^<img\b/i,'<img alt="Epikblox Beta"') : attr(result,'alt',()=>'Epikblox Beta');
  return result.replace(/^<img\b/i,'<img data-temp-logo');
}
function markupWithBody(html) {
  if(!/<body\b/i.test(html)){
    if(/<html\b/i.test(html)) html=html.replace(/(<\/head\s*>|<html\b[^>]*>(?!\s*<head\b))/i,'$1<body>').replace(/<\/html\s*>/i,'</body></html>');
    else html='<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>'+html+'</body></html>';
  }
  if(!/<head\b/i.test(html)) html=html.replace(/<body\b/i,'<head></head><body');
  return html;
}
export function transformTempHTML(html,base) {
  let result=markupWithBody(html).replace(/<header\b(?=[^>]*\bid=["']site-header["'])[^>]*>[\s\S]*?<\/header\s*>/i,classicHeader)
    .replace(/<div\b(?=[^>]*\bid=["']shared-header["'])[^>]*>\s*(?:<a\b[^>]*>[\s\S]*?<\/a\s*>\s*)?<\/div\s*>/i,classicHeader);
  if(!result.includes('id="temp-header"')) result=result.replace(/<body\b[^>]*>/i,tag=>tag+classicHeader);
  result=result.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>|<style\b[^>]*>[\s\S]*?<\/style\s*>|<(?:a|area|form|link|button|input|img|source|iframe|audio|video|meta)\b[^>]*>/gi,tag=>{
    if(/^<(?:button|input)\b/i.test(tag)) return attr(tag,'formaction',s=>tempURL(s,base));
    if(/^<(?:a|area|form)\b/i.test(tag)){
      if(/\sdownload(?=[\s=>])/i.test(tag)) return attr(tag,'href',s=>resourceURL(s,base));
      return attr(tag,/^<form/i.test(tag)?'action':'href',s=>{
        const scoped=tempURL(s,base);
        return scoped===s ? resourceURL(s,base) : scoped;
      });
    }
    if(/^<(?:img|source)\b/i.test(tag)) return attr(brandedImage(tag,base),'src',s=>resourceURL(s,base));
    if(/^<iframe\b/i.test(tag)) return attr(tag,'src',s=>{const scoped=tempURL(s,base);return scoped===s?resourceURL(s,base):scoped;});
    if(/^<(?:audio|video)\b/i.test(tag)) return attr(attr(tag,'src',s=>resourceURL(s,base)),'poster',s=>resourceURL(s,base));
    if(/^<script\b/i.test(tag)){
      const opening=tag.slice(0,tag.indexOf('>')+1);
      const src=getAttr(opening,'src');
      if(src){
        try {if(navigationScripts.test(new URL(src,base).pathname))return '';}catch{}
        const mapped=tempClientURL(src,base);
        return attr(mapped===src?tag:tag.replace(attributePattern('integrity'),''),'src',()=>mapped===src?resourceURL(src,base):mapped);
      }
      if(/\btype\s*=\s*["']importmap["']/i.test(tag)) return tag.replace(/^(<script\b[^>]*>)([\s\S]*)(<\/script\s*>)$/i,(_,open,json,close)=>{
        try{
          const data=JSON.parse(json);
          const remap=entries=>Object.fromEntries(Object.entries(entries).map(([k,v])=>[k,typeof v==='string'?tempClientURL(v,base):v]));
          if(data.imports)data.imports=remap(data.imports);
          if(data.scopes)data.scopes=Object.fromEntries(Object.entries(data.scopes).map(([k,v])=>{const u=new URL(k,base);return [u.origin===new URL(base).origin?'/temp/_client'+u.pathname:k,remap(v)];}));
          return open+JSON.stringify(data).replaceAll('<','\\u003c')+close;
        } catch {return open+json+close;}
      });
      if(/\btype\s*=\s*["'](?:application\/ld\+json|application\/json)["']/i.test(tag))return tag;
      return tag.replace(/^(<script\b[^>]*>)([\s\S]*)(<\/script\s*>)$/i,(_,open,code,close)=>open+transformTempClient(code,base)+close);
    }
    if(/^<link\b/i.test(tag)){
      const rel=(getAttr(tag,'rel')||'').toLowerCase().split(/\s+/);
      if(rel.includes('icon'))return '';
      return attr(tag,'href',s=>rel.includes('canonical')?tempURL(s,base):resourceURL(s,base));
    }
    if(/^<meta\b/i.test(tag) && ['og:image','twitter:image'].includes(getAttr(tag,'property')||getAttr(tag,'name')))
      return attr(tag,'content',s=>isBrandImage(s,base)?new URL(classicLogoPath,base).href:s);
    return tag;
  });
  result=result.replace(/<body\b/i,'<body data-temp-classic');
  result=result.replace(/<head\b[^>]*>/i,tag=>tag+'<script src="'+classicScriptPath+'?v='+navigationVersion+'"></script>');
  return siteAppearanceHTML(result.replace(/<\/head\s*>/i,'<link rel="icon" href="/Epic.ico?v=epik"><link rel="stylesheet" href="/temp/_style.css?v='+navigationVersion+'"></head>'));
}

function remap(request,url) {
  const headers=new Headers(request.headers);
  for(const name of ['If-None-Match','If-Modified-Since','Range','If-Range']) headers.delete(name);
  return new Request(url,new Request(request,{headers,...(request.cf?{cf:request.cf}:{})}));
}
function headersFor(response) {
  const headers=new Headers(response.headers);
  for(const name of ['Content-Length','Content-Encoding','ETag','Last-Modified'])headers.delete(name);
  headers.set('Cache-Control','private, no-store');
  headers.set('X-Robots-Tag','noindex, nofollow');
  return headers;
}
const missing=()=>new Response(null,{status:404,headers:{'Cache-Control':'no-store'}});
const methodDenied=()=>new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
export function classicTempPages(previous) {
  return {...previous,async fetch(request,env,ctx){
    const url=new URL(request.url),path=url.pathname;
    if(path!=='/temp'&&!path.startsWith('/temp/'))return previous.fetch(request,env,ctx);
    const read=['GET','HEAD'].includes(request.method);
    if(path===classicLogoPath || path===classicScriptPath) {
      if(!read)return methodDenied();
      return env?.ASSETS ? env.ASSETS.fetch(request) : previous.fetch(request,env,ctx);
    }
    if(path==='/temp/_style.css'){
      if(!read)return methodDenied();
      return new Response(request.method==='HEAD'?null:classicCSS,{headers:{'Content-Type':'text/css; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'}});
    }
    const client=path.startsWith('/temp/_client/')?path.slice('/temp/_client'.length):null;
    if(client!==null && (!read || !canScopeScript(client)))return missing();
    const original=client||tempOriginalPath(path);
    if(!original)return missing();
    if(!read && !canonicalPagePath130(original))return methodDenied();

    const target=new URL(url);target.pathname=original;
    // The public download landing uses the pinned release asset on the normal website.
    const download=original==='/download'&&read&&env?.ASSETS;
    if(download)target.pathname='/download/';
    const response=await (download?env.ASSETS.fetch(remap(request,target)):previous.fetch(remap(request,target),env,ctx));
    const headers=headersFor(response), location=headers.get('Location');
    const type=headers.get('Content-Type')||'';
    const options={status:response.status,statusText:response.statusText,headers};
    if(location && response.status>=300 && response.status<400) {
      headers.set('Location',client?tempClientURL(location,target.href):tempURL(location,target.href));
      return new Response(request.method==='HEAD'?null:response.body,options);
    }
    if(client){
      if(!response.ok || request.method==='HEAD')return new Response(request.method==='HEAD'?null:response.body,options);
      if(!/(?:javascript|ecmascript)/i.test(type))return missing();
      return new Response(transformTempClient(await response.text(),target.href),options);
    }
    if(/\b(?:text\/html|application\/xhtml\+xml)\b/i.test(type)){
      return new Response(request.method==='HEAD'?null:transformTempHTML(await response.text(),target.href),options);
    }
    // Propagate the original denial. A successful extensionless data endpoint is never a page.
    if(response.status>=400){
      if(request.method==='HEAD')return new Response(null,options);
      const title={401:'Sign in required',403:'Access denied',404:'Page not found',410:'Page unavailable',429:'Too many requests'}[response.status]||'Page unavailable';
      const plain=type.startsWith('text/plain')?(await response.text()).trim():'';
      const escape=s=>s.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
      const message=plain?'<p>'+escape(plain)+'</p>':'';
      headers.set('Content-Type','text/html; charset=utf-8');
      return new Response(transformTempHTML('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+' â Epikblox</title></head><body><main><h1>'+title+'</h1>'+message+'</main></body></html>',target.href),options);
    }
    return missing();
  }};
}
