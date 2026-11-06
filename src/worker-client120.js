// Single-window gameplay release. Existing backend, account policy and data are inherited.
import worker from './worker-native115.js';
import {retiredClient117,newDownload117} from './client-release117.js';
export {EpikApi} from './worker-native115.js';
export default {...worker,async fetch(request,env,ctx){
 const blocked=retiredClient117(request,{enabled:env.CLIENT117_CUTOFF==='true'});if(blocked)return blocked;
 const response=await worker.fetch(request,env,ctx),path=new URL(request.url).pathname;
 if(['/native-desktop/latest.json','/native-desktop/updates/latest.json','/native-preview/latest.json','/native/latest.json','/download/latest.yml','/download/windows.json'].includes(path)){const headers=new Headers(response.headers);headers.set('Cache-Control','no-store');headers.set('X-EpikBlox-Client-Release','0.3.3');return new Response(response.body,{status:response.status,headers});}
 if(!/^\/(?:new\/)?download(?:\/|$)/.test(path)||request.method!=='GET'||!response.ok||!response.headers.get('Content-Type')?.includes('text/html')||!/^[a-f0-9]{64}$/.test(env.CLIENT117_INSTALLER_SHA256||''))return response;
 const headers=new Headers(response.headers);for(const key of ['Content-Length','Content-Encoding','ETag'])headers.delete(key);
 return new Response(newDownload117(await response.text(),env.CLIENT117_INSTALLER_SHA256),{status:response.status,headers});
}};
