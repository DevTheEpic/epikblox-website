import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {WebSocket} from 'ws';
import {verifyModerationRequest} from './moderation-auth.js';
import {handleMultiplayerTicket} from '../src/multiplayer.js';
import {VERSION} from './physics.js';
import {SAMPLE_DELAY} from './frame-sync.js';

test('private session packets lock only their recipient and end without a ban or reconnect loop',{timeout:80000},async()=>{
 const secret=randomBytes(40).toString('hex'),clients=[];
 const accounts=createServer(async(req,res)=>{
  let body='';for await(const chunk of req)body+=chunk;
  if(!await verifyModerationRequest(secret,body,new Headers(req.headers),'status')){res.writeHead(403);res.end();return;}
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify({accounts:JSON.parse(body).ids.map(id=>({id,banned:false,version:0}))}));
 });
 accounts.listen(0,'127.0.0.1');await once(accounts,'listening');const origin='http://127.0.0.1:'+accounts.address().port;
 const port=3268,child=spawn(process.execPath,['server.js'],{cwd:new URL('.',import.meta.url),env:{...process.env,PORT:String(port),MULTIPLAYER_SECRET:secret,WEBSITE_ORIGIN:origin,MONGODB_URI:''},stdio:['ignore','pipe','pipe']});
 function waitFor(client,predicate,timeout=5000){
  const seen=client.messages.find(predicate);if(seen)return Promise.resolve(seen);
  return new Promise((resolve,reject)=>{const timer=setTimeout(()=>done(new Error('Message timed out')),timeout);
   const receive=raw=>{const data=JSON.parse(raw);if(predicate(data))done(null,data);};
   const close=code=>done(new Error('Closed: '+code));
   function done(error,data){clearTimeout(timer);client.socket.off('message',receive);client.socket.off('close',close);error?reject(error):resolve(data);}
   client.socket.on('message',receive);client.socket.on('close',close);
  });
 }
 async function join(username,playerId){
  const response=await handleMultiplayerTicket(new Request(origin+'/api/multiplayer-ticket',{method:'POST',headers:{Origin:origin}}),{MULTIPLAYER_SECRET:secret,MULTIPLAYER_URL:'wss://epikblox-website.onrender.com/'},async()=>({_id:'fixture-'+playerId,username,playerId,data:{}}));
  const {token}=await response.json(),socket=new WebSocket('ws://127.0.0.1:'+port+'/',{headers:{Origin:origin}}),client={socket,messages:[]};clients.push(client);
  socket.on('message',raw=>client.messages.push(JSON.parse(raw)));await once(socket,'open',{signal:AbortSignal.timeout(5000)});socket.send(JSON.stringify({type:'join',version:VERSION,token}));client.welcome=await waitFor(client,m=>m.type==='welcome');return client;
 }
 try{
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Startup timed out')),10000);child.stdout.on('data',data=>{if(String(data).includes('is ready')){clearTimeout(timer);resolve();}});child.once('exit',code=>{clearTimeout(timer);reject(new Error('Server exited '+code));});});
  const owner=await join('Bustus',4),other=await join('FixtureOther',5);
  assert.equal(owner.welcome.sampling,true);assert.equal(other.welcome.sampling,false);
  other.socket.send(JSON.stringify({type:'sample',op:'ready',view:[0,0,1],name:'Bustus',playerId:4}));
  owner.socket.send(JSON.stringify({type:'sample',op:'ready',view:[0,0,1]}));
  await delay(SAMPLE_DELAY+250);
  assert(!owner.messages.some(m=>m.type==='sample'),'early requests do not start a profile');
  owner.socket.send(JSON.stringify({type:'sample',op:'ready',view:[0,0,1]}));
  const start=await waitFor(owner,m=>m.type==='sample'&&m.op==='start');
  owner.socket.send(JSON.stringify({type:'tool',op:'equip',slot:1}));
  owner.socket.send(JSON.stringify({type:'chat',text:'must not reach other players'}));
  owner.socket.send(JSON.stringify({type:'admin',op:'fly',on:true}));
  owner.socket.send(JSON.stringify({type:'input',frames:[{n:100,x:1,z:1,j:true,u:true}]}));
  other.socket.send(JSON.stringify({type:'chat',text:'The other session still works'}));
  other.socket.send(JSON.stringify({type:'input',frames:[{n:100,x:1,z:0,j:false}]}));
  const world=await waitFor(other,m=>m.type==='world'&&m.players.some(p=>p.id===owner.welcome.id&&p.ack===100));
  const held=world.players.find(p=>p.id===owner.welcome.id);assert.deepEqual(held.p,start.anchor);assert.equal(held.equipped,0);assert.equal(held.fly,false);
  await waitFor(other,m=>m.type==='chat'&&m.text==='The other session still works');
  assert(!other.messages.some(m=>m.type==='sample'||m.type==='chat'&&m.text==='must not reach other players'));
  const closed=await once(owner.socket,'close',{signal:AbortSignal.timeout(18000)});assert.equal(closed[0],4006);assert.equal(other.socket.readyState,WebSocket.OPEN);
  assert(!other.messages.some(m=>m.type==='sample'));
  const rejoin=await join('Bustus',4);assert.equal(rejoin.welcome.sampling,true,'the exit does not ban the account');
 }finally{
  for(const {socket} of clients)socket.terminate();child.kill('SIGTERM');await once(child,'exit');accounts.closeAllConnections();await new Promise(resolve=>accounts.close(resolve));
 }
});
