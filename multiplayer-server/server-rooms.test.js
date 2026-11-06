import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {WebSocket} from 'ws';
import {signModerationRequest,verifyModerationRequest} from './moderation-auth.js';
import {handleMultiplayerTicket} from '../src/multiplayer.js';
import {VERSION} from './physics.js';

test('real WebSocket rooms enforce 20, isolate worlds, expose public players and promote a queue after a vacancy',{timeout:60000},async()=>{
 const secret=randomBytes(40).toString('hex'),clients=[],banned=new Set();
 const accounts=createServer(async(req,res)=>{
  let body='';for await(const chunk of req)body+=chunk;
  if(req.url==='/api/internal/game-stats'){res.setHeader('Content-Type','application/json');res.end('{"ok":true}');return;}
  if(!await verifyModerationRequest(secret,body,new Headers(req.headers),'status')){res.writeHead(403);res.end();return;}
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify({accounts:JSON.parse(body).ids.map(id=>({id,banned:banned.has(id),version:0}))}));
 });
 accounts.listen(0,'127.0.0.1');await once(accounts,'listening');const origin='http://127.0.0.1:'+accounts.address().port;
 const probe=createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port;await new Promise(r=>probe.close(r));
 const base='http://127.0.0.1:'+port;
 const child=spawn(process.execPath,['server.js'],{cwd:new URL('.',import.meta.url),env:{...process.env,PORT:String(port),MULTIPLAYER_SECRET:secret,WEBSITE_ORIGIN:origin,MONGODB_URI:''},stdio:['ignore','pipe','pipe']});
 let errors='';child.stderr.on('data',s=>errors+=s);
 function waitFor(client,predicate,timeout=10000){
  const found=client.messages.find(predicate);if(found)return Promise.resolve(found);
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>done(new Error('Message timed out: '+errors)),timeout);
   const receive=raw=>{const data=JSON.parse(raw);if(predicate(data))done(null,data);},close=code=>done(new Error('Closed: '+code));
   function done(error,data){clearTimeout(timer);client.socket.off('message',receive);client.socket.off('close',close);error?reject(error):resolve(data);}
   client.socket.on('message',receive);client.socket.on('close',close);
  });
 }
 async function ticket(n,serverId){
  const response=await handleMultiplayerTicket(new Request(origin+'/api/multiplayer-ticket?game=crossroads'+(serverId?'&serverId='+serverId:''),{method:'POST',headers:{Origin:origin,'User-Agent':'EpikbloxApp/Desktop/1.290.11422'}}),{MULTIPLAYER_SECRET:secret,MULTIPLAYER_URL:'wss://epikblox-website.onrender.com/'},async()=>({_id:'fixture-'+n,username:'Fixture'+n,playerId:n,data:{},policyAcceptance:{version:"2026-10-12"}}));
  assert.equal(response.status,200);return (await response.json()).token;
 }
 async function join(n,serverId){
  const token=await ticket(n,serverId);
  const socket=new WebSocket(base.replace('http:','ws:')+'/', ['epikblox-v1','epikblox-ticket.'+token], {headers:{Origin:origin}}),client={socket,messages:[]};clients.push(client);
  socket.on('message',raw=>client.messages.push(JSON.parse(raw)));await once(socket,'open',{signal:AbortSignal.timeout(10000)});
  socket.send(JSON.stringify({type:'join',version:VERSION,token}));return client;
 }
 try{
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Startup timed out '+errors)),15000);child.stdout.on('data',s=>{if(String(s).includes('is ready')){clearTimeout(timer);resolve();}});child.once('exit',c=>{clearTimeout(timer);reject(new Error('Server exited '+c+' '+errors));});});
  const first=await join(1),welcome=await waitFor(first,m=>m.type==='welcome');
  assert.equal(welcome.maxPlayers,20);assert.equal(welcome.gameId,'crossroads');
  const batch=await Promise.all(Array.from({length:20},(_,i)=>join(i+2)));
  const welcomes=await Promise.all(batch.map(c=>waitFor(c,m=>m.type==='welcome')));
  const counts=new Map();for(const m of [welcome,...welcomes])counts.set(m.serverId,(counts.get(m.serverId)||0)+1);
  assert.deepEqual([...counts.values()].sort((a,b)=>b-a),[20,1]);
  const second=batch[welcomes.findIndex(m=>m.serverId!==welcome.serverId)];
  const world=await waitFor(second,m=>m.type==='world');assert.equal(world.players.length,1);
  const queued=await join(22,welcome.serverId);assert.equal((await waitFor(queued,m=>m.type==='queued')).position,1);
  const listing=await (await fetch(base+'/servers?game=crossroads')).json();assert.deepEqual(listing.servers.map(s=>s.players).sort((a,b)=>b-a),[20,1]);
  assert.equal(listing.servers.find(s=>s.id===welcome.serverId).waiting,1);
  assert(listing.servers.every(s=>s.members.every(p=>Object.keys(p).sort().join(',')==='name,playerId')));
  const privateListing=await fetch(base+'/servers?game=build:123');assert.equal(privateListing.status,400);
  banned.add('fixture-1');const body=JSON.stringify({ids:['fixture-1'],banned:true});
  assert.equal((await fetch(base+'/internal/moderation',{method:'POST',body,headers:await signModerationRequest(secret,body,'invalidate')})).status,204);
  const promoted=await waitFor(queued,m=>m.type==='welcome');assert.equal(promoted.serverId,welcome.serverId);assert.equal(promoted.players.length,20);
  const after=await (await fetch(base+'/servers?game=crossroads')).json();assert(after.servers.every(s=>s.players<=20));assert.equal(after.servers.find(s=>s.id===welcome.serverId).waiting,0);
  // The page's HTTPS prejoin can wait without the old engine's join deadline,
  // then hand the same account's occupied seat to the unchanged game client.
  const token=await ticket(23,welcome.serverId);
  const post=async(body,id)=>{const response=await fetch(base+'/api/game-transport',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...(id?{Authorization:'Bearer '+id}:{})},body:JSON.stringify(body)});assert.equal(response.status,200);return response.json();};
  const pending=await post({join:{type:'join',version:VERSION,profileVersion:2,token}});let seq=0;
  async function pollFor(type){const end=Date.now()+10000;while(Date.now()<end){const data=await post({sequence:++seq,messages:[]},pending.id);const found=data.messages.map(JSON.parse).find(m=>m.type===type);if(found)return found;await new Promise(r=>setTimeout(r,50));}throw new Error('HTTPS '+type+' timed out');}
  assert.equal((await pollFor('queued')).position,1);
  const victim=after.servers.find(s=>s.id===welcome.serverId).members.find(p=>p.playerId!==22).playerId;
  banned.add('fixture-'+victim);const removal=JSON.stringify({ids:['fixture-'+victim],banned:true});
  assert.equal((await fetch(base+'/internal/moderation',{method:'POST',body:removal,headers:await signModerationRequest(secret,removal,'invalidate')})).status,204);
  assert.equal((await pollFor('welcome')).serverId,welcome.serverId);
  const resumed=await join(23,welcome.serverId),resumedWelcome=await waitFor(resumed,m=>m.type==='welcome');
  assert.equal(resumedWelcome.serverId,welcome.serverId);assert.equal(resumedWelcome.players.length,20);
  const final=await (await fetch(base+'/servers?game=crossroads')).json();
  assert.equal(final.servers.find(s=>s.id===welcome.serverId).members.filter(p=>p.playerId===23).length,1);
 }finally{
  for(const c of clients)c.socket.terminate();child.kill('SIGTERM');if(child.exitCode===null)await once(child,'exit');accounts.closeAllConnections();await new Promise(r=>accounts.close(r));
 }
});
