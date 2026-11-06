import {isSitePagePath,pageURL} from '../epikblox-blank/public/new/page-paths.js';
export const UI_RESOLVED=Symbol('UI presentation already resolved');
export function preferredUIRedirect(request){
 if(!['GET','HEAD'].includes(request.method))return null;
 const url=new URL(request.url),path=url.pathname;
 if(!isSitePagePath(path)||path==='/logout')return null;
 const classic=/(?:^|;\s*)epik_ui=classic(?:;|$)/.test(request.headers.get('Cookie')||'');
 if(classic)return null;
 return new Response(null,{status:303,headers:{Location:pageURL(path+url.search),'Cache-Control':'private, no-store',Vary:'Cookie'}});
}
