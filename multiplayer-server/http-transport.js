import {EventEmitter} from 'node:events';
import {randomBytes,createHash} from 'node:crypto';
import {mergeWorld} from './world-delivery.js';

export function createHTTPTransport({origin,allowedOrigins=[origin],verifyJoin,connect,capacity=()=>true,now=Date.now}){
 const sessions=new Map(),joins=new Map();
 class Socket extends EventEmitter{
  constructor(){super();this.transport='http';this.readyState=1;this.bufferedAmount=0;this.out=[];this.last=now();this.sequence=0;this.cached=null;}
  send(data){
   if(this.readyState!==1)return;let text=String(data);const message=JSON.parse(text);
   if(message.type==='world'){
    const index=this.out.findIndex(raw=>JSON.parse(raw).type==='world');
    if(index!==-1){const old=this.out.splice(index,1)[0];this.bufferedAmount-=Buffer.byteLength(old);text=JSON.stringify(mergeWorld(JSON.parse(old),message));}
   }else if(message.type==='combat'&&message.op==='map-reset'){
    this.out=this.out.filter(raw=>JSON.parse(raw).type!=='world');this.bufferedAmount=this.out.reduce((size,raw)=>size+Buffer.byteLength(raw),0);
   }
   if(this.bufferedAmount+Buffer.byteLength(text)>2097152){this.close(1013,'Connection too slow');return;}
   this.out.push(text);this.bufferedAmount+=Buffer.byteLength(text);
  }
  close(code=1000,reason=''){if(this.readyState===3)return;this.readyState=3;this.closed={code,reason};this.emit('close',code,Buffer.from(reason));}
 }
 function collect(socket){const messages=socket.out.splice(0);socket.bufferedAmount=0;return {messages,...(socket.closed?{closed:socket.closed}:{})};}
 async function handle(request,response){
  const reply=(body,status=200)=>{response.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});response.end(JSON.stringify(body));};
  if(request.method!=='POST'||!allowedOrigins.includes(request.headers.origin)||request.headers['content-type']?.split(';')[0]!=='application/json'){reply({error:'Forbidden'},403);return;}
  let data;try{let text='';for await(const chunk of request){text+=chunk;if(Buffer.byteLength(text)>32768)throw Error();}data=JSON.parse(text);}catch{reply({error:'Invalid request'},400);return;}
  if(data?.join){
   const joinKey=createHash('sha256').update(JSON.stringify(data.join)).digest('hex'),previous=joins.get(joinKey);
   let identity;try{if(data.join.type!=='join')throw Error();identity=verifyJoin(data.join,Boolean(previous));}catch{reply({error:'Invalid login ticket'},403);return;}
   // A proxy can discard the successful response. Retry the same signed join
   // without consuming its single-use ticket or creating a second character.
   if(previous){if(previous.socket.readyState!==1){reply({error:'Connection expired'},401);return;}reply(previous.response);return;}
   if([...sessions.values()].filter(s=>s.readyState===1).length>=128||!capacity(identity)){reply({error:'Server full'},503);return;}
   const id=randomBytes(32).toString('base64url'),socket=new Socket();sessions.set(id,socket);connect(socket);socket.emit('message',Buffer.from(JSON.stringify(data.join)),false);
   const joined={id,...collect(socket)};socket.joinKey=joinKey;joins.set(joinKey,{response:joined,socket});
   reply(joined);return;
  }
  const id=request.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1],socket=sessions.get(id);
  if(!socket){reply({error:'Connection expired'},401);return;}
  if(data?.close){socket.close(1000,'Client disconnected');sessions.delete(id);joins.delete(socket.joinKey);reply(collect(socket));return;}
  if(data?.sequence===socket.sequence&&socket.cached){reply(socket.cached);return;}
  if(!Number.isSafeInteger(data?.sequence)||data.sequence!==socket.sequence+1||!Array.isArray(data.messages)||data.messages.length>24||data.messages.some(m=>typeof m!=='string'||Buffer.byteLength(m)>4096)){reply({error:'Invalid batch'},400);return;}
  socket.last=now();socket.sequence=data.sequence;
  for(const message of data.messages){if(socket.readyState!==1)break;socket.emit('message',Buffer.from(message),false);}
  socket.cached=collect(socket);reply(socket.cached);
 }
 const timer=setInterval(()=>{for(const [id,socket] of sessions)if(now()-socket.last>45000){socket.close(1001,'Connection expired');sessions.delete(id);joins.delete(socket.joinKey);}},5000);timer.unref?.();
 return {handle,get size(){return [...sessions.values()].filter(s=>s.readyState===1).length;},dispose(){clearInterval(timer);for(const socket of sessions.values())socket.close(1012,'Server restarting');sessions.clear();joins.clear();}};
}
