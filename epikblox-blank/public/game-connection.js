import {readJSONResponse} from './json-response.js';
// Try WebSocket first. HTTPS batches use the same authoritative rooms and account tickets.
export const CONNECTION_OPEN=1,CONNECTION_CONNECTING=0;
export function createGameConnection(url,{WebSocketClass=globalThis.WebSocket,fetcher=fetch,onFallback=()=>{},httpOnly=false}={}){
 let native,mode='websocket',closed=false,welcomed=false,timer,id=null,sequence=0,pollTimer,queue=[],joining=false;
 const api={readyState:0,onopen:null,onmessage:null,onclose:null,onerror:null,
  get bufferedAmount(){return mode==='websocket'?(native?.bufferedAmount||0):queue.reduce((n,s)=>n+s.length,0);},
  send(text){if(api.readyState!==1)return;if(mode==='websocket')native.send(text);else{
   // A delayed request must not accumulate seconds of obsolete walking input.
   if(JSON.parse(text).type==='input'){
    const inputs=queue.flatMap((raw,i)=>JSON.parse(raw).type==='input'?[i]:[]);
    if(inputs.length>=6)queue.splice(inputs[0],1);
   }
   if(queue.length>=128){finish(1013,'Connection too slow');return;}queue.push(text);if(!id&&!joining)openHTTP();
  }},
  close(code=1000,reason=''){if(closed)return;closed=true;clearTimeout(timer);clearTimeout(pollTimer);if(mode==='websocket')native?.close(code,reason);else{if(id)fetcher('/api/game-transport',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+id},body:JSON.stringify({close:true,session:id}),keepalive:true}).catch(()=>{});finish(code,reason);}}
 };
 function finish(code,reason){const was=api.readyState;closed=true;api.readyState=3;clearTimeout(timer);clearTimeout(pollTimer);if(was!==3)api.onclose?.({code,reason});}
 function deliver(data){for(const text of data.messages||[]){try{if(JSON.parse(text).type==='welcome')welcomed=true;}catch{}api.onmessage?.({data:text});}if(data.closed)finish(data.closed.code,data.closed.reason);}
 async function post(data,retry=false){
  const body=JSON.stringify({...data,...(id?{session:id}:{})}),options={method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json',...(id?{Authorization:'Bearer '+id}:{})},body,cache:'no-store'};
  for(let attempt=0;;attempt++){
   let response;
   try{response=await fetcher('/api/game-transport',{...options,signal:AbortSignal.timeout(15000)});}
   catch(error){if(!retry||attempt||closed)throw error;continue;}
   if(retry&&!attempt&&!closed&&[429,502,503,504].includes(response.status)){await response.body?.cancel();continue;}
   let result;
   try{result=await readJSONResponse(response,'The game server');}
   catch(error){if(retry&&!attempt&&!closed)continue;throw error;}
   if(!response.ok)throw Error(result.error||'Game connection failed ('+response.status+').');return result;
  }
 }
 async function openHTTP(){joining=true;try{const join=JSON.parse(queue.shift());if(join.type!=='join')throw Error('Join first');const data=await post({join},true);id=data.id;if(closed)return;deliver(data);if(!closed)pollTimer=setTimeout(poll,0);}catch(error){api.onerror?.(error);finish(1006,error.message||'HTTPS connection failed.');}finally{joining=false;}}
 async function poll(){if(closed)return;try{const data=await post({sequence:++sequence,messages:queue.splice(0,24)},true);if(closed)return;deliver(data);if(!closed)pollTimer=setTimeout(poll,75);}catch(error){api.onerror?.(error);finish(1006,error.message||'HTTPS connection interrupted.');}}
 function fallback(){if(closed||mode==='http')return;mode='http';clearTimeout(timer);if(native){native.onopen=native.onmessage=native.onerror=native.onclose=null;native.close();}api.readyState=1;onFallback();queueMicrotask(()=>api.onopen?.());}
 if(httpOnly){queueMicrotask(fallback);return api;}
 try{native=new WebSocketClass(url);native.onopen=()=>{api.readyState=1;api.onopen?.();};native.onmessage=event=>{welcomed=true;clearTimeout(timer);api.onmessage?.(event);};native.onerror=()=>{if(!welcomed)fallback();};native.onclose=event=>{if(!closed&&!welcomed&&![4001,4002,4003,4004,1008].includes(event.code))fallback();else finish(event.code,event.reason);};timer=setTimeout(()=>{if(!welcomed)fallback();},25000);}catch{queueMicrotask(fallback);}
 return api;
}
