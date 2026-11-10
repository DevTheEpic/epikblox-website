import previous from './worker-search125.js';
import {classicTempPages} from './temp-pages.js';
import {cleanRoutes130} from './site-routes130.js';
import {STUDIO_UPDATE_PATH, studioUpdate} from '../multiplayer-server/studio-update.js';
import {handleBundleDownload,handleInstallerDownload} from './bundle-download.js';
export {EpikApi} from './worker-search125.js';
const site=classicTempPages(cleanRoutes130(previous));
export default {...site,async fetch(request,env,ctx){
 if(new URL(request.url).pathname===STUDIO_UPDATE_PATH){
  let appUpdateId=null;
  try {
   const response=await env.ASSETS.fetch(new Request(new URL('/download/bundle.json',request.url)));
   if(response.ok)appUpdateId=(await response.json()).nativeVersion || null;
  } catch {}
  return studioUpdate(request,'website',appUpdateId);
 }
 const pathname=new URL(request.url).pathname;
 if(pathname==='/download/einstall.exe')return handleInstallerDownload(request,env);
 if(['/download/Epikblox64.zip','/download/Epikblox.zip','/download/Epikblox%20Windows.zip'].includes(pathname))return handleBundleDownload(request,env);
 return site.fetch(request,env,ctx);
}};
