import WebSocket from 'ws';
export const SITE='https://epikblox-website.justusguy421.workers.dev';
export const SERVER='wss://epikblox-website.onrender.com/';
export const AGENT='EpikbloxApp/Desktop/1.290.11423 EpikbloxNative/0.3.0';
export async function readJSON(response,limit=4*1024*1024) {
  if(!response.ok)throw Error('Game service returned HTTP '+response.status+'.');
  let size=0;const chunks=[];
  for await(const chunk of response.body){size+=chunk.length;if(size>limit)throw Error('Game service response is too large.');chunks.push(Buffer.from(chunk));}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export function validateJoin(m){
  if(!m||m.type!=='join'||typeof m.token!=='string'||m.token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(m.token))throw Error('Invalid game ticket.');
  if(m.server!==SERVER)throw Error('Untrusted game server.');
  if(typeof m.gameId!=='string'||!(/^(crossroads|doomspire|fencing|midnight-sword-fight|speeding-wall|moon-falling|terrian-test|teapots-of-doom)$/.test(m.gameId)||/^community:[1-9][0-9]{0,14}:[1-9][0-9]{0,14}$/.test(m.gameId)))throw Error('Unsupported game ID.');
  return {type:'join',version:13,token:m.token};
}
// The HTTP relay caches each sequence. Retries must reuse exactly the same body,
// including the initial join: changing it can duplicate actions or consume tickets.
export class Relay {
  constructor(join,{receive,failed,alive=()=>{},fetcher=fetch}){this.join=join;this.receive=receive;this.failed=failed;this.fetch=fetcher;this.alive=alive;this.sequence=0;this.queue=[];this.closed=false;this.controller=new AbortController();}
  send(m){const text=JSON.stringify(m);if(this.closed||text.length>4096||this.queue.length>=24)return false;this.queue.push(text);return true;}
  async exchange(body){
    let last;
    for(let attempt=0;attempt<3&&!this.closed;attempt++)try{
      const r=await this.fetch(SITE+'/api/game-transport',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Origin:SITE,'User-Agent':AGENT,...(this.session?{Authorization:'Bearer '+this.session}:{})},body,signal:AbortSignal.any([this.controller.signal,AbortSignal.timeout(12000)])});
      if(r.status>=400&&r.status<500){this.rejected=true;throw Error('Game relay rejected the session. Reconnect to request a fresh ticket.');}
      return await readJSON(r);
    }catch(e){last=e;if(this.closed||this.rejected)break;}
    throw last||Error('Connection closed.');
  }
  async start(){try{
    let body=JSON.stringify({join:this.join});this.join=null;
    while(!this.closed){const response=await this.exchange(body);if(this.closed)break;
      if(!this.session){if(typeof response.id!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(response.id))throw Error('Invalid relay session.');this.session=response.id;}
      this.alive();
      if(!Array.isArray(response.messages)||response.messages.length>512)throw Error('Invalid relay response.');
      for(const raw of response.messages)this.receive(typeof raw==='string'?JSON.parse(raw):raw);
      if(response.closed)throw Error(typeof response.closed.reason==='string'?response.closed.reason.slice(0,160):'Game connection closed.');
      await new Promise(resolve=>setTimeout(resolve,40));
      const messages=[];let bytes=0;while(this.queue.length&&messages.length<24&&bytes+this.queue[0].length<24000){const next=this.queue.shift();messages.push(next);bytes+=next.length;}
      body=JSON.stringify({session:this.session,sequence:++this.sequence,messages});
    }
  }catch(e){if(!this.closed)this.failed(e.message);}finally{this.close();}}
  close(){if(this.closed)return;this.closed=true;this.controller.abort();if(this.session)this.fetch(SITE+'/api/game-transport',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Origin:SITE,'User-Agent':AGENT,...(this.session?{Authorization:'Bearer '+this.session}:{})},body:JSON.stringify({session:this.session,close:true}),signal:AbortSignal.timeout(3000)}).catch(()=>{});}
}
export class Connection {
  constructor(ticket,{receive,failed,alive=()=>{}}){this.join=validateJoin(ticket);this.receive=receive;this.failed=failed;this.alive=alive;this.closed=false;this.opened=false;this.welcomed=false;}
  start(){
    this.socket=new WebSocket(SERVER,{headers:{Origin:SITE,'User-Agent':AGENT},handshakeTimeout:12000,maxPayload:4*1024*1024,perMessageDeflate:false,followRedirects:false});
    this.deadline=setTimeout(()=>this.fail('The game server did not complete the join.'),45000);
    this.socket.on('open',()=>{this.opened=true;this.socket.send(JSON.stringify(this.join));this.join=null;});
    this.socket.on('message',raw=>{try{const m=JSON.parse(raw.toString());if(m.type==='welcome'||m.type==='queued'){clearTimeout(this.deadline);this.welcomed=m.type==='welcome';}this.alive();this.receive(m);}catch{this.fail('Invalid game server response.');}});
    this.socket.on('error',()=>{if(!this.opened&&!this.closed&&!this.relay){clearTimeout(this.deadline);this.relay=new Relay(this.join,{receive:this.receive,alive:this.alive,failed:reason=>this.fail(reason)});this.join=null;this.relay.start();}else if(this.opened)this.fail('The connection was interrupted.');});
    this.socket.on('ping',()=>this.alive());
    this.socket.on('close',(code)=>{if(!this.closed&&!this.relay)this.fail(code===1000?'The game server ended this session.':'The connection was interrupted.');});
  }
  send(m){if(this.closed)return false;if(this.relay)return this.relay.send(m);if(this.socket?.readyState!==WebSocket.OPEN||this.socket.bufferedAmount>65536)return false;this.socket.send(JSON.stringify(m));return true;}
  fail(reason){if(this.closed)return;this.close();this.failed(reason);}
  close(){this.closed=true;clearTimeout(this.deadline);this.relay?.close();if(this.socket){this.socket.removeAllListeners('message');this.socket.on('error',()=>{});this.socket.terminate();}}
}
