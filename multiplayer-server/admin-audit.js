import {randomUUID} from 'node:crypto';
import {signModerationRequest} from './moderation-auth.js';

export function createAdminAudit({origin,secret,fetchAudit=fetch,uuid=randomUUID,now=Date.now,log=console.warn}){
 const queue=[];let running=null,closed=false,retries=0;
 function append(event){
  if(closed)return;
  if(queue.length>=4096){log('Admin audit queue is full.');return;}
  queue.push({id:uuid(),at:now(),...event});
 }
 const service={
  record({adminId,op,detail,gameId}){
   if(typeof adminId!=='string'||typeof op!=='string'||typeof detail!=='string')return;
   append({adminId,op,detail:detail.slice(0,80),gameId:typeof gameId==='string'?gameId.slice(0,60):''});
  },
  flush(){
   if(running)return running;
   if(!queue.length)return Promise.resolve(true);
   const batch=queue.slice(0,32),body=JSON.stringify({events:batch});
   running=(async()=>{
    try{
     const response=await fetchAudit(new URL('/api/internal/admin-audit',origin),{method:'POST',body,headers:await signModerationRequest(secret,body,'admin-audit'),redirect:'manual',signal:AbortSignal.timeout(12000)});
     if(!response.ok||(await response.json()).ok!==true)throw Error();
     queue.splice(0,batch.length);retries=0;return true;
    }catch{retries++;if(retries===1||retries%30===0)log('Admin audit will retry saving.');return false;}
    finally{running=null;}
   })();return running;
  },
  diagnostics(){return {pending:queue.length,retries};},
  async close(){closed=true;clearInterval(timer);for(let n=0;queue.length&&n<8;n++)if(!await service.flush())break;}
 };
 const timer=setInterval(()=>service.flush(),2000);timer.unref?.();
 return service;
}
