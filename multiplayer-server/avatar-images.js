import {Worker} from 'node:worker_threads';
import {isCreationId} from '../epikblox-blank/public/creations.js';
import {CATALOG_ITEMS} from '../epikblox-blank/public/catalog-items.js';
export function createAvatarImages({origin}){
 const cache=new Map(),pending=new Map();let active=0;const waiting=[];
 let renderer=null,nextId=0;const jobs=new Map();
 function generate(query){
  if(!renderer){
   renderer=new Worker(new URL('./avatar-image-worker.js',import.meta.url),{workerData:{origin}});renderer.unref();
   renderer.on('message',message=>{const job=jobs.get(message.id);if(!job)return;jobs.delete(message.id);clearTimeout(job.timer);if(message.error)job.reject(Object.assign(Error(message.error),{status:message.status}));else job.resolve(message.svg);});
   const failed=()=>{renderer=null;for(const job of jobs.values()){clearTimeout(job.timer);job.reject(Error('Avatar renderer restarted'));}jobs.clear();};renderer.on('error',failed);renderer.on('exit',failed);
  }
  return new Promise((resolve,reject)=>{const id=++nextId,timer=setTimeout(()=>{jobs.delete(id);reject(Error('Avatar rendering timed out'));},45000);jobs.set(id,{resolve,reject,timer});renderer.postMessage({id,query});});
 }
 return async function handle(request,response){
  const fail=status=>{response.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});response.end(JSON.stringify({error:'Avatar temporarily unavailable. Please retry.'}));};
  if(request.method!=='GET'&&request.method!=='HEAD'){fail(405);return;}
  const url=new URL(request.url,origin),user=url.searchParams.get('user'),item=url.searchParams.get('item');
  if(!(user&&/^[a-z0-9_]{3,20}$/i.test(user))&&!(item&&(isCreationId(item)||CATALOG_ITEMS.some(i=>i.id===item)))){fail(400);return;}
  const query=user?'user='+encodeURIComponent(user.toLowerCase()):'item='+item;
  try{
   let hit=cache.get(query);
   if(!hit||hit.expires<Date.now()){
    if(!pending.has(query)){
     if(pending.size>=32){fail(503);return;}
     const slot=new Promise(resolve=>{if(active<2){active++;resolve();}else waiting.push(resolve);});
     pending.set(query,slot.then(()=>generate(query)).then(svg=>{const value={svg,expires:Date.now()+30000};if(cache.size>=40)cache.delete(cache.keys().next().value);cache.set(query,value);return value;}).finally(()=>{pending.delete(query);if(waiting.length)waiting.shift()();else active--;}));
    }
    hit=await pending.get(query);
   }
   response.writeHead(200,{'Content-Type':'image/svg+xml; charset=utf-8','Cache-Control':'public,max-age=30','X-Content-Type-Options':'nosniff'});response.end(request.method==='HEAD'?undefined:hit.svg);
  }catch(error){fail(error.status||503);}
 };
}
