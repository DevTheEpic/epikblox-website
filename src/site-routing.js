import {isSitePagePath,pageURL} from '../epikblox-blank/public/new/page-paths.js';
export const UI_RESOLVED=Symbol('UI presentation already resolved');
export function currentSiteURL(request){
 const url=new URL(request.url);
 let path=url.pathname;
 try{path=decodeURIComponent(path).replace(/\/{2,}/g,'/');}catch{return null;}
 if(!isSitePagePath(path)||/^\/logout(?:\/|\/index\.html)?$/.test(path))return null;
 return pageURL(path+url.search);
}
export function currentSiteRedirect(request){
 if(!['GET','HEAD'].includes(request.method))return null;
 const location=currentSiteURL(request);
 if(!location)return null;
 const headers=new Headers({Location:location,'Cache-Control':'private, no-store'});
 if(/(?:^|;\s*)epik_ui=/.test(request.headers.get('Cookie')||''))headers.append('Set-Cookie','epik_ui=; Path=/; Max-Age=0; Secure; SameSite=Lax');
 return new Response(null,{status:303,headers});
}
export function removeRetiredUIOption(html){
 return html.replace(/<section\b(?=[^>]*\bid=["']ui-preference["'])[^>]*>[\s\S]*?<\/section\s*>/gi,'')
  .replace(/<script\b(?=[^>]*\bsrc=["']\/ui-preference\.js(?:[?#][^"']*)?["'])[^>]*>[\s\S]*?<\/script\s*>/gi,'');
}
