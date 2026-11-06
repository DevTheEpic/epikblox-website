import {randomUUID} from 'node:crypto';
import {signModerationRequest} from './moderation-auth.js';

export function statsGameId(value){
 if(typeof value!=='string'||value.startsWith('build:'))return null;
 const community=/^community:([1-9][0-9]{0,14}):[1-9][0-9]{0,14}$/.exec(value);
 return community?'community-'+community[1]:/^[a-z][a-z0-9-]{0,40}$/.test(value)?value:null;
}

export function createGameStats({origin,secret,fetchStats=fetch,uuid=randomUUID,log=console.warn}){
 const queue=[],counted=new WeakSet();let running=null,closed=false,retries=0;
 function append(event){
  if(closed)return;
  if(queue.length>=8192){log('Game stats queue is full.');return;}
  queue.push({id:uuid(),...event});
 }
 function eventFor(player){const gameId=statsGameId(player.room.gameId||player.room.id);return gameId?{userId:player.id,gameId}:null;}
 const service={
  recordPlay(player){const event=eventFor(player);if(!event||counted.has(player))return;counted.add(player);append({kind:'play',...event});},
  recordDeath(player,killer){const event=eventFor(player);if(event)append({kind:'death',...event,killerId:killer&&killer!==player?killer.id:null});},
  flush(){
   if(running)return running;
   if(!queue.length)return Promise.resolve(true);
   const batch=queue.slice(0,32),body=JSON.stringify({events:batch});
   running=(async()=>{
    try{
     const response=await fetchStats(new URL('/api/internal/game-stats',origin),{method:'POST',body,headers:await signModerationRequest(secret,body,'game-stats'),redirect:'manual',signal:AbortSignal.timeout(12000)});
     if(!response.ok||(await response.json()).ok!==true)throw Error();
     queue.splice(0,batch.length);retries=0;return true;
    }catch{retries++;if(retries===1||retries%30===0)log('Game stats will retry saving.');return false;}
    finally{running=null;}
   })();return running;
  },
  diagnostics(){return {pending:queue.length,retries};},
  async close(){closed=true;clearInterval(timer);for(let n=0;queue.length&&n<8;n++)if(!await service.flush())break;}
 };
 const timer=setInterval(()=>service.flush(),2000);timer.unref?.();
 return service;
}
