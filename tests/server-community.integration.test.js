import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {createHmac} from 'node:crypto';
import {WebSocket} from 'ws';
import {VERSION} from '../multiplayer-server/physics.js';
import {newBuildWorld} from '../src/build-model.js';
import {handleBuild} from '../src/build.js';
import {memoryDatabase} from './helpers/memory-database.js';
import {ObjectId} from 'mongodb';

test('real Render server shares community rooms between native WebSocket and HTTPS, and renders avatar images off-thread', {timeout:45000},async t=>{
 const buildId=crypto.randomUUID(),buildOwner={_id:new ObjectId(),playerId:4,username:'Bustus',usernameKey:'bustus'},buildEditor={_id:new ObjectId(),playerId:50,username:'Example',usernameKey:'example'},database=memoryDatabase({users:[buildOwner,buildEditor],privateBuildGames:[{_id:'4:'+buildId,id:buildId,name:'Build Together',owner:4,collaborators:[50],revision:1,world:newBuildWorld()}]});
 const fixture=http.createServer(async(req,res)=>{
  if(req.url==='/api/internal/moderation'){let raw='';for await(const chunk of req)raw+=chunk;const ids=JSON.parse(raw).ids;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({accounts:ids.map(id=>({id,banned:false,version:0}))}));return;}
  if(req.url==='/api/community-games/1'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({id:1,name:'Shared Test',gameId:'community:1:2',world:newBuildWorld()}));return;}
  if(req.url==='/api/build/internal/status'){let body='';for await(const chunk of req)body+=chunk;const response=await handleBuild(new Request(origin+req.url,{method:'POST',headers:req.headers,body}),{MULTIPLAYER_SECRET:secret},async()=>null,(_,cb)=>cb(database));res.writeHead(response.status,Object.fromEntries(response.headers));res.end(await response.text());return;}
  if(req.url?.startsWith('/api/avatar-profile?')){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({profile:{username:'Example',equippedItems:['cone']},items:[],catalog:false}));return;}
  try{const path=new URL(req.url,'http://local').pathname;const bytes=await readFile(new URL(path.startsWith('/src/')?'..'+path:'../epikblox-blank/public'+path,import.meta.url));res.end(bytes);}catch{res.writeHead(404);res.end();}
 });fixture.listen(0,'127.0.0.1');await once(fixture,'listening');t.after(()=>fixture.close());
 const origin='http://127.0.0.1:'+fixture.address().port,secret='isolated-test-secret-with-no-real-data';
 const portProbe=http.createServer();portProbe.listen(0,'127.0.0.1');await once(portProbe,'listening');const port=portProbe.address().port;await new Promise(resolve=>portProbe.close(resolve));
 const child=spawn(process.execPath,['multiplayer-server/server.js'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:String(port),WEBSITE_ORIGIN:origin,MULTIPLAYER_SECRET:secret},stdio:['ignore','pipe','pipe']});let logs='';child.stdout.on('data',data=>logs+=data);child.stderr.on('data',data=>logs+=data);t.after(()=>child.kill('SIGTERM'));
 await Promise.race([new Promise(resolve=>{child.stdout.on('data',()=>{if(logs.includes('service is ready'))resolve();});}),once(child,'exit').then(()=>{throw Error(logs);}),new Promise((_,reject)=>{const timer=setTimeout(()=>reject(Error('Server start timeout: '+logs)),15000);timer.unref();})]);
 const customHat=crypto.randomUUID(),outfits={NativePlayer:['cone',customHat],ProxyPlayer:['2026-epikblox-visor']};
 const token=(id,equippedItems=outfits[id],gameId='community:1:2',playerId=0)=>{const now=Math.floor(Date.now()/1000),body=Buffer.from(JSON.stringify({sub:id,name:id,playerId,equippedItems,aud:'epikblox-test',iat:now,exp:now+60,jti:crypto.randomUUID(),gameId,appClient:'desktop',colors:Object.fromEntries(['head','torso','leftarm','rightarm','leftleg','rightleg'].map(p=>[p,'#aaaaaa']))})).toString('base64url');return body+'.'+createHmac('sha256',secret).update(body).digest('base64url');};
 const idle=[];for(let i=0;i<8;i++){const empty=new WebSocket('ws://127.0.0.1:'+port,{origin});idle.push(empty);t.after(()=>empty.close());await once(empty,'open');}
 const signedNative=token('NativePlayer',outfits.NativePlayer,'community:1:2',19);
 const socket=new WebSocket('ws://127.0.0.1:'+port,['epikblox-v1','epikblox-ticket.'+signedNative],{origin});t.after(()=>socket.close());
 const nativeWelcome=new Promise((resolve,reject)=>{socket.on('open',()=>socket.send(JSON.stringify({type:'join',version:VERSION,token:signedNative})));socket.on('message',raw=>{const data=JSON.parse(raw);if(data.type==='welcome')resolve(data);});socket.on('error',reject);});
 const native=await nativeWelcome;for(const empty of idle)empty.close();assert.equal(native.gameId,'community:1:2');assert.equal(native.inputBatchSize,32);assert.equal(native.players[0].name,'NativePlayer');
 assert.deepEqual(native.players[0].equippedItems,outfits.NativePlayer);
 assert.equal(native.players[0].playerId,19,'player-list actions use the public account number supplied by the verified ticket');
 const caughtUp=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Buffered movement did not catch up')),5000);const receive=raw=>{const data=JSON.parse(raw),self=data.players?.find(p=>p.id==='NativePlayer');if(data.type==='world'&&self?.ack>=80){clearTimeout(timer);socket.off('message',receive);resolve(self);}};socket.on('message',receive);});
 for(let i=1;i<=80;i++)socket.send(JSON.stringify({type:'input',revision:0,frames:[{n:i,x:0,z:0,j:i===8}]}));
 const caught=await caughtUp;assert.equal(socket.readyState,WebSocket.OPEN,'an 80-message movement burst stays connected');assert.equal(caught.revision,native.players[0].revision);assert.equal(caught.playerId,19,'world updates keep the public account number');
 const nextProxyJoin=()=>new Promise(resolve=>{const receive=raw=>{const data=JSON.parse(raw);if(data.type==='join'&&data.player.name==='ProxyPlayer'){socket.off('message',receive);resolve(data.player);}};socket.on('message',receive);});
 const proxySeen=nextProxyJoin();
 const post=(data,id)=>fetch('http://127.0.0.1:'+port+'/api/game-transport',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...(id?{Authorization:'Bearer '+id}:{})},body:JSON.stringify(data)}).then(r=>r.json());
 const joined=await post({join:{type:'join',version:VERSION,token:token('ProxyPlayer')}});assert.ok(joined.id);let messages=joined.messages,sequence=0;
 for(let i=0;i<20&&!messages.some(raw=>JSON.parse(raw).type==='welcome');i++){const batch=await post({sequence:++sequence,messages:[]},joined.id);assert.equal(batch.closed,undefined);messages.push(...batch.messages);}
 const welcome=messages.map(raw=>JSON.parse(raw)).find(data=>data.type==='welcome');assert.ok(welcome,'HTTPS player receives welcome');assert.equal(welcome.gameId,'community:1:2');assert.deepEqual(new Set(welcome.players.map(p=>p.name)),new Set(['NativePlayer','ProxyPlayer']));
 assert.deepEqual(welcome.players.find(p=>p.name==='NativePlayer').equippedItems,outfits.NativePlayer);
 assert.deepEqual((await proxySeen).equippedItems,outfits.ProxyPlayer);
 const start=welcome.players.find(p=>p.name==='ProxyPlayer').p;
 await post({sequence:++sequence,messages:[...Array.from({length:8},(_,batch)=>JSON.stringify({type:'input',revision:0,frames:Array.from({length:32},(_,i)=>({n:batch*32+i+1,x:1,z:0,j:false}))})),JSON.stringify({type:'tool',op:'equip',slot:2,equipSeq:1})]},joined.id);
 const image=await fetch('http://127.0.0.1:'+port+'/avatar-image?user=Example');assert.equal(image.status,200);const svg=await image.text();assert.match(svg,/<svg/);assert.doesNotMatch(svg,/Some accessories/);
 const later=await post({sequence:++sequence,messages:[]},joined.id);const states=later.messages.map(raw=>JSON.parse(raw)).filter(data=>data.type==='world');assert.ok(states.length);const moved=states.at(-1).players.find(p=>p.name==='ProxyPlayer');assert.equal(moved.revision,welcome.players.find(p=>p.name==='ProxyPlayer').revision,'256 buffered proxy frames must not reset the player');assert.ok(moved.p[0]>start[0], 'HTTPS input moves the player in the real shared physics simulation');
 assert.equal(moved.equipSeq,1);assert.equal(moved.equipped,2,'the server accepts and acknowledges the allowed tool');
 await post({sequence:++sequence,messages:[JSON.stringify({type:'tool',op:'equip',slot:99,equipSeq:2})]},joined.id);
 let rejected;
 for(let i=0;i<20&&!rejected;i++){
  await new Promise(resolve=>setTimeout(resolve,20));
  const batch=await post({sequence:++sequence,messages:[]},joined.id);
  rejected=batch.messages.map(JSON.parse).flatMap(m=>m.players||[]).find(p=>p.name==='ProxyPlayer'&&p.equipSeq===2);
 }
 assert.ok(rejected);assert.equal(rejected.equipped,2,'the denied slot is acknowledged without granting it');
 await post({close:true},joined.id);
 const changedSeen=nextProxyJoin(),changedOutfit=['cheez-hat',customHat];
 const rejoined=await post({join:{type:'join',version:VERSION,token:token('ProxyPlayer',changedOutfit)}});
 assert.ok(rejoined.id);assert.deepEqual((await changedSeen).equippedItems,changedOutfit,'existing players receive the new outfit after a reconnect');
 await post({close:true},rejoined.id);
 const message=(socket,predicate)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>{socket.off('message',receive);reject(Error('Build update timeout: '+logs));},8000);const receive=raw=>{const data=JSON.parse(raw);if(predicate(data)){clearTimeout(timer);socket.off('message',receive);resolve(data);}};socket.on('message',receive);});
 const buildSocket=async(id,playerId)=>{const ws=new WebSocket('ws://127.0.0.1:'+port,{origin});t.after(()=>ws.close());const welcome=message(ws,data=>data.type==='welcome');ws.on('open',()=>ws.send(JSON.stringify({type:'join',version:VERSION,token:token(id,[],'build:'+buildId,playerId)})));return {ws,welcome:await welcome};};
 const a=await buildSocket('BuildOwner',4),b=await buildSocket('BuildEditor',50);assert.equal(a.welcome.build.world.version,1);assert.equal(b.welcome.players.length,2);
 const held=message(a.ws,data=>data.type==='world'&&data.players.some(p=>p.id==='BuildEditor'&&p.editorTool==='build'));b.ws.send(JSON.stringify({type:'editor-tool',tool:'build'}));await held;
 const nextA=message(a.ws,data=>data.type==='build'),nextB=message(b.ws,data=>data.type==='build');
 const edit=new Request(origin+'/api/build/games/'+buildId+'/edits',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({operationId:'shared-brick',edits:[{id:'shared',before:null,after:{id:'shared',name:'Brick',p:[10,2,0],s:[4,1.2,2],q:[0,0,0,1],shape:1,color:'#c4281c',surface:'studs'}}]})});
 assert.equal((await handleBuild(edit,{MULTIPLAYER_SECRET:secret},async()=>buildOwner,(_,cb)=>cb(database))).status,200);
 const [stateA,stateB]=await Promise.all([nextA,nextB]);assert.deepEqual(stateA.world,stateB.world);assert.equal(stateA.world.parts.length,3);
 const startBuild=b.welcome.players.find(p=>p.id==='BuildEditor').p[0],movedBuild=message(b.ws,data=>data.type==='world'&&data.players.some(p=>p.id==='BuildEditor'&&p.p[0]>startBuild+.1));b.ws.send(JSON.stringify({type:'input',revision:0,frames:Array.from({length:6},(_,i)=>({n:i+1,x:1,z:0,j:false}))}));await movedBuild;
 const removed=once(b.ws,'close');await database.collection('privateBuildGames').updateOne({id:buildId},{$pull:{collaborators:50}});const [code]=await removed;assert.equal(code,4004);
 assert.equal((await (await fetch('http://127.0.0.1:'+port+'/health')).json()).buildMultiplayer,1);
});
