import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createHmac,randomBytes,randomUUID} from 'node:crypto';
import {WebSocket} from 'ws';
import {VERSION} from './physics.js';
import {verifyModerationRequest} from './moderation-auth.js';

test('portable multiplayer requires a signed portable ticket; normal website clients keep working',async()=>{
 const secret=randomBytes(40).toString('hex'),port='3266';
 const accounts=createServer(async(req,res)=>{
  let body='';for await(const part of req)body+=part;
  if(!await verifyModerationRequest(secret,body,new Headers(req.headers),'status')){res.writeHead(403);res.end();return;}
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify({accounts:JSON.parse(body).ids.map(id=>({id,banned:false,version:0}))}));
 });
 accounts.listen(0,'127.0.0.1');await once(accounts,'listening');
 const origin='http://127.0.0.1:'+accounts.address().port;
 const child=spawn(process.execPath,['server.js'],{cwd:new URL('.',import.meta.url),env:{...process.env,MULTIPLAYER_SECRET:secret,WEBSITE_ORIGIN:origin,PORT:port},stdio:['ignore','pipe','pipe']});
 const sockets=new Set();
 function ticket(portable=false,expiration=60){
  const now=Math.floor(Date.now()/1000);
  const body=Buffer.from(JSON.stringify({sub:randomUUID(),name:'PortableTest',aud:'epikblox-test',iat:now,exp:now+expiration,jti:randomUUID(),portable,
   colors:{head:'#f5cd30',torso:'#0d69ac',leftarm:'#f5cd30',rightarm:'#f5cd30',leftleg:'#4b974b',rightleg:'#4b974b'}})).toString('base64url');
  return body+'.'+createHmac('sha256',secret).update(body).digest('base64url');
 }
 function connect(token,requestOrigin=origin,portable=false){return new Promise((resolve,reject)=>{
  const socket=new WebSocket('ws://127.0.0.1:'+port+'/',portable?['epikblox-portable-v1']:[],{headers:{Origin:requestOrigin}});sockets.add(socket);
  const timer=setTimeout(()=>{socket.terminate();reject(new Error('Handshake timed out'));},5000);
  const done=result=>{clearTimeout(timer);resolve(result);};
  socket.on('open',()=>socket.send(JSON.stringify({type:'join',version:VERSION,token})));
  socket.on('message',raw=>{const data=JSON.parse(raw);if(data.type==='welcome'){done('welcome');socket.close();}});
  socket.on('unexpected-response',(_,response)=>{response.resume();done('http'+response.statusCode);socket.terminate();});
  socket.on('close',code=>done('close'+code));socket.on('error',()=>{});
 });}
 try{
  await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(new Error('Server did not start')),10000);
   child.stdout.on('data',data=>{if(String(data).includes('is ready')){clearTimeout(timer);resolve();}});
   child.once('exit',code=>{clearTimeout(timer);reject(new Error('Server exited: '+code));});
  });
  assert.equal(await connect(ticket()),'welcome');
  assert.equal(await connect(ticket(true),'null'),'http403');
  assert.equal(await connect(ticket(false),'null',true),'close1008');
  const singleUse=ticket(true);
  assert.equal(await connect(singleUse,'null',true),'welcome');
  assert.equal(await connect(singleUse,'null',true),'close1008');
  assert.equal(await connect(ticket(true,-1),'null',true),'close1008');
 }finally{for(const socket of sockets)socket.terminate();child.kill('SIGTERM');await once(child,'exit');accounts.closeAllConnections();await new Promise(resolve=>accounts.close(resolve));}
});
