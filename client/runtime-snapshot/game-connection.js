import {readJSONResponse} from './json-response.js';
// Try WebSocket first. HTTPS batches use the same authoritative rooms and account tickets.
export const CONNECTION_OPEN=1,CONNECTION_CONNECTING=0;
export function createGameConnection(url,{WebSocketClass=globalThis.WebSocket,fetcher=fetch,onFallback=()=>{},httpOnly=false}={}){
 let native,mode='websocket',closed=false,welcomed=false,timer,id=null,sequence=0,pollTimer,queue=[],joining=false,polling=false,inputBatchSize=6;
 const messageListeners=new Set();
 const bytes=text=>new TextEncoder().encode(text).length;
 function enqueue(text){
  // Pack adjacent input batches without skipping a simulation step or moving a
  // tool action across them. A slow poll can carry seconds of input in one trip.
  const last=queue.at(-1);
  if(last){try{
   const a=JSON.parse(last),b=JSON.parse(text);
   if(a.type==='input'&&b.type==='input'&&a.revision===b.revision&&Array.isArray(a.frames)&&Array.isArray(b.frames)&&a.frames.length+b.frames.length<=inputBatchSize){
    const packed=JSON.stringify({...a,frames:[...a.frames,...b.frames]});
    if(bytes(packed)<=4096){queue[queue.length-1]=packed;return;}
   }
  }catch{}}
  queue.push(text);
 }
 function schedule(delay=0){if(closed||polling||!id)return;clearTimeout(pollTimer);pollTimer=setTimeout(poll,delay);}
 function batch(){
  const messages=[];
  while(queue.length&&messages.length<24){
   // Account for escaping each message string and the session envelope, too.
   if(bytes(JSON.stringify({sequence:sequence+1,session:id,messages:[...messages,queue[0]]}))>32000)break;
   messages.push(queue.shift());
  }
  return messages;
 }
 const api={readyState:0,onopen:null,onmessage:null,onclose:null,onerror:null,
  addEventListener(type,listener){if(type==='message'&&typeof listener==='function')messageListeners.add(listener);},
  removeEventListener(type,listener){if(type==='message')messageListeners.delete(listener);},
  get bufferedAmount(){return mode==='websocket'?(native?.bufferedAmount||0):queue.reduce((n,s)=>n+s.length,0);},
  send(text){if(api.readyState!==1)return;if(mode==='websocket')native.send(text);else{
   // These are fixed simulation steps, not replaceable position updates.
   // Dropping one changes every later acknowledgement and pulls the player back.
   enqueue(text);if(queue.length>128){finish(1013,'Connection too slow');return;}
   if(!id&&!joining)openHTTP();else schedule();
  }},
  close(code=1000,reason=''){if(closed)return;closed=true;clearTimeout(timer);clearTimeout(pollTimer);if(mode==='websocket')native?.close(code,reason);else{if(id)fetcher('/api/game-transport',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+id},body:JSON.stringify({close:true,session:id}),keepalive:true}).catch(()=>{});finish(code,reason);}}
 };
 function finish(code,reason){const was=api.readyState;closed=true;api.readyState=3;clearTimeout(timer);clearTimeout(pollTimer);if(was!==3)api.onclose?.({code,reason});}
 function emitMessage(data){
  // The gameplay handler and chat subscriptions share the same transport. Native
  // WebSocket and HTTPS must expose the same currentTarget and message events.
  const event={type:'message',data,target:api,currentTarget:api};
  try{api.onmessage?.(event);}finally{for(const listener of [...messageListeners]){try{listener.call(api,event);}catch(error){globalThis.reportError?.(error);}}}
 }
 function deliver(data){for(const text of data.messages||[]){try{const message=JSON.parse(text);if(message.type==='welcome'){welcomed=true;if(message.inputBatchSize===32)inputBatchSize=32;}}catch{}emitMessage(text);}if(data.closed)finish(data.closed.code,data.closed.reason);}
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
 async function openHTTP(){joining=true;try{const join=JSON.parse(queue.shift());if(join.type!=='join')throw Error('Join first');const data=await post({join},true);id=data.id;if(closed)return;deliver(data);schedule();}catch(error){api.onerror?.(error);finish(1006,error.message||'HTTPS connection failed.');}finally{joining=false;}}
 async function poll(){if(closed||polling)return;polling=true;try{const messages=batch();const data=await post({sequence:++sequence,messages},true);if(closed)return;deliver(data);}catch(error){api.onerror?.(error);finish(1006,error.message||'HTTPS connection interrupted.');}finally{polling=false;schedule(queue.length?0:75);}}
 function fallback(){if(closed||mode==='http')return;mode='http';clearTimeout(timer);if(native){native.onopen=native.onmessage=native.onerror=native.onclose=null;native.close();}api.readyState=1;onFallback();queueMicrotask(()=>api.onopen?.());}
 if(httpOnly){queueMicrotask(fallback);return api;}
 try{native=new WebSocketClass(url);native.onopen=()=>{api.readyState=1;api.onopen?.();};native.onmessage=event=>{welcomed=true;clearTimeout(timer);emitMessage(event.data);};native.onerror=()=>{if(!welcomed)fallback();};native.onclose=event=>{if(!closed&&!welcomed&&![4001,4002,4003,4004,1008].includes(event.code))fallback();else finish(event.code,event.reason);};timer=setTimeout(()=>{if(!welcomed)fallback();},25000);}catch{queueMicrotask(fallback);}
 return api;
}
