import {Worker} from 'node:worker_threads';
import {createHash} from 'node:crypto';
import {isCreationId} from '../epikblox-blank/public/creations.js';
import {CATALOG_ITEMS} from '../epikblox-blank/public/catalog-items.js';
// The entire job, including queue wait, finishes before the edge's 20s deadline.
export function createAvatarImages({origin,deadlineMs=16000,maxPending=8,workerFactory=()=>new Worker(new URL('./avatar-image-worker.js',import.meta.url),{workerData:{origin}}),fetchProfile=fetch,onMetric=()=>{}}){
 const cache=new Map(),pending=new Map(),profiles=new Map(),waiting=[],jobs=new Map();
 let active=0,renderer=null,nextId=0;
 function worker(){
  if(renderer)return renderer;
  const current=workerFactory();renderer=current;current.unref?.();
  current.on('message',message=>{const job=jobs.get(message.id);if(!job)return;jobs.delete(message.id);if(message.error)job.reject(Object.assign(Error(message.error),{status:message.status}));else job.resolve(message.svg);});
  const failed=()=>{if(renderer!==current)return;renderer=null;for(const job of jobs.values())job.reject(Error('Avatar renderer restarted'));jobs.clear();};
  current.on('error',failed);current.on('exit',failed);return current;
 }
 function generate(data,deadline,signal){
  return new Promise((resolve,reject)=>{
   const id=++nextId,w=worker();
   const abort=()=>{jobs.delete(id);if(signal.reason==='deadline'&&renderer===w){renderer=null;for(const other of jobs.values())other.reject(Error('Avatar renderer deadline exceeded'));jobs.clear();w.terminate?.();}else w.postMessage({cancel:id});reject(Error('Avatar deadline exceeded'));};
   signal.addEventListener('abort',abort,{once:true});
   jobs.set(id,{resolve:value=>{signal.removeEventListener('abort',abort);resolve(value);},reject:error=>{signal.removeEventListener('abort',abort);reject(error);}});
   w.postMessage({id,data,deadline});
  });
 }
 function pump(){
  while(active<2&&waiting.length){
   const job=waiting.shift();if(job.controller.signal.aborted)continue;
   active++;onMetric({name:'queue-wait',ms:Date.now()-job.started});
   Promise.resolve().then(job.run).then(job.resolve,job.reject).finally(()=>{active--;pump();});
  }
 }
 function profile(query,signal){
  if(!profiles.has(query)){
   const task=fetchProfile(origin+'/api/avatar-profile?'+query,{redirect:'error',cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(Math.min(5000,deadlineMs))])}).then(async response=>{if(!response.ok)throw Object.assign(Error('Avatar unavailable'),{status:response.status===404?404:503});return response.json();}).finally(()=>profiles.delete(query));profiles.set(query,task);
  }
  return profiles.get(query);
 }
 return async function handle(request,response){
  const fail=status=>{if(response.destroyed||response.writableEnded)return;response.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','Retry-After':'3'});response.end(JSON.stringify({error:'Avatar temporarily unavailable. Please retry.'}));};
  if(!['GET','HEAD'].includes(request.method)){fail(405);return;}
  const url=new URL(request.url,origin),user=url.searchParams.get('user'),item=url.searchParams.get('item');
  if(!(user&&/^[a-z0-9_]{3,20}$/i.test(user))&&!(item&&(isCreationId(item)||CATALOG_ITEMS.some(i=>i.id===item)))){fail(400);return;}
  const query=user?'user='+encodeURIComponent(user.toLowerCase()):'item='+item;
  let job=pending.get(query);
  if(!job){
   if(pending.size>=maxPending){onMetric({name:'overload'});fail(503);return;}
   const controller=new AbortController(),started=Date.now();
   let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});
   job={controller,started,resolve,reject,promise,clients:0};pending.set(query,job);
   const timer=setTimeout(()=>{controller.abort('deadline');reject(Error('Avatar deadline exceeded'));},deadlineMs);
   job.run=async()=>{
    const data=await profile(query,controller.signal);if(controller.signal.aborted)throw Error('Cancelled');
    // Version is derived from authoritative appearance metadata, never a caller's query parameter.
    const version=createHash('sha256').update('avatar-render-v3:'+JSON.stringify(data)).digest('hex');
    const hit=cache.get(version);if(hit)return hit;
    const svg=await generate(data,started+deadlineMs,controller.signal);if(controller.signal.aborted)throw Error('Cancelled');
    const value={svg,version};if(cache.size>=40)cache.delete(cache.keys().next().value);cache.set(version,value);return value;
   };
   promise.finally(()=>{clearTimeout(timer);pending.delete(query);const index=waiting.indexOf(job);if(index>=0)waiting.splice(index,1);}).catch(()=>{});
   waiting.push(job);pump();
  }
  job.clients++;
  let closed=false;const close=()=>{if(closed)return;closed=true;if(--job.clients===0){job.controller.abort();job.reject(Error('No portrait consumers'));}};
  response.once?.('close',close);
  try{
   const hit=await job.promise;if(response.destroyed)return;
   const etag='"'+hit.version+'"';
   const headers={'Content-Type':'image/svg+xml; charset=utf-8','Cache-Control':'no-cache',ETag:etag,'X-Content-Type-Options':'nosniff','Server-Timing':`avatar;dur=${Date.now()-job.started}`};
   if(request.headers?.['if-none-match']===etag){response.writeHead(304,headers);response.end();}
   else{response.writeHead(200,headers);response.end(request.method==='HEAD'?undefined:hit.svg);}
  }catch(error){fail(error.status===404?404:503);}finally{response.off?.('close',close);close();}
 };
}
