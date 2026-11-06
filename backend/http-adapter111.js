import {EventEmitter} from 'node:events';
export function nodeRequest111(request,path){
 return {method:request.method,url:path,headers:Object.fromEntries(request.headers),socket:{remoteAddress:request.headers.get('CF-Connecting-IP')||'unknown'},
  async *[Symbol.asyncIterator](){const reader=request.body?.getReader();if(!reader)return;try{for(;;){const {value,done}=await reader.read();if(done)return;yield Buffer.from(value);}}finally{reader.releaseLock();}}
 };
}
export function dispatchNode111(handler,request,path){
 return new Promise(resolve=>{
  let controller,responded=false,done=false;
  const response=new EventEmitter();response.destroyed=false;response.socket={setTimeout(){}};
  const stream=new ReadableStream({start(c){controller=c;},cancel(){response.destroy();}},{highWaterMark:262144,size:chunk=>chunk.byteLength});
  Object.defineProperty(response,'writableLength',{get:()=>Math.max(0,262144-(controller.desiredSize??0))});
  const finish=()=>{if(done)return false;done=true;request.signal.removeEventListener('abort',abort);response.emit('close');return true;};
  response.writeHead=(status,headers={})=>{if(responded)return;responded=true;resolve(new Response([204,205,304].includes(status)||request.method==='HEAD'?null:stream,{status,headers}));};
  response.write=chunk=>{if(done)return false;if(!responded)response.writeHead(200);const bytes=typeof chunk==='string'?new TextEncoder().encode(chunk):chunk;
   if(response.writableLength+bytes.byteLength>2097152){response.destroy();return false;}controller.enqueue(bytes);return controller.desiredSize>0;};
  response.end=chunk=>{if(done)return;if(chunk!==undefined)response.write(chunk);if(!responded)response.writeHead(200);if(finish())controller.close();};
  response.destroy=()=>{if(done)return;response.destroyed=true;if(finish())controller.error(new Error('Connection closed'));};
  const abort=()=>response.destroy();request.signal.addEventListener('abort',abort,{once:true});
  if(request.signal.aborted){abort();resolve(new Response(null,{status:499}));return;}
  Promise.resolve().then(()=>handler(nodeRequest111(request,path),response)).catch(()=>{if(done)return;if(!responded)response.writeHead(503,{'Content-Type':'application/json','Cache-Control':'no-store'});response.end(JSON.stringify({error:'Game service unavailable.'}));});
 });
}
