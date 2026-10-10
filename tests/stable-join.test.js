import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {ObjectId} from 'mongodb';
import {createHTTPTransport} from '../multiplayer-server/http-transport.js';
import {createSocketSender,mergeWorld} from '../multiplayer-server/world-delivery.js';
import {createGameConnection} from '../epikblox-blank/public/game-connection.js';
import {createJoinRetry,shouldFallbackToHTTP} from '../epikblox-blank/public/join-retry.js';
import {isOwner,isCoOwner,permissionsFor,PERMISSIONS,handleAdmin,handleModerationStatus} from '../src/moderation.js';
import {isAdminName} from '../multiplayer-server/admin-access.js';
import {roleFor} from '../epikblox-blank/public/chat-roles.js';
import {signModerationRequest} from '../multiplayer-server/moderation-auth.js';
import {memoryDatabase} from './helpers/memory-database.js';

test('repeated brief welcomes cannot reset the retry budget; a stable connection can',()=>{
 let now=0;const retry=createJoinRetry({now:()=>now});
 for(let i=0;i<5;i++){retry.welcome();now+=1000;assert.notEqual(retry.next(),null);}
 retry.welcome();now+=1000;assert.equal(retry.next(),null);
 retry.welcome();now+=31000;assert.equal(retry.next(),1000);
 assert.equal(shouldFallbackToHTTP({code:1013}),false);assert.equal(shouldFallbackToHTTP({code:4003}),false);assert.equal(shouldFallbackToHTTP({code:1006}),true);
});

test('congested native sockets preserve part deltas but replace obsolete player states',()=>{
 const sent=[],socket={readyState:1,bufferedAmount:70000,send:s=>sent.push(JSON.parse(s)),close:()=>assert.fail('must tolerate a temporary backlog')},send=createSocketSender();
 send(socket,{type:'world',epoch:1,parts:[{id:1,p:[1,0,0]}],players:[{id:'a',p:[1,0,0]}],projectiles:[{id:5}]});
 for(let i=2;i<1000;i++)send(socket,{type:'world',epoch:1,parts:[{id:2,p:[i,0,0]}],players:[{id:'a',p:[i,0,0]}]});
 assert.equal(sent.length,0);send(socket,{type:'chat',text:'hello'});assert.equal(sent[0].type,'chat');
 socket.bufferedAmount=0;send(socket,{type:'world',epoch:1,parts:[{id:2,p:[1000,0,0]}],players:[]});
 assert.deepEqual(sent[1].parts,[{id:1,p:[1,0,0]},{id:2,p:[1000,0,0]}]);assert.deepEqual(sent[1].projectiles,[{id:5}]);
 assert.deepEqual(mergeWorld(sent[1],{type:'world',epoch:2,parts:[]}).parts,[]);
});

test('a delayed HTTPS poll stays joined after hundreds of world updates and keeps final deltas',async t=>{
 let socket;const origin='https://epik.test',transport=createHTTPTransport({origin,verifyJoin:()=>{},connect:s=>{socket=s;s.on('message',()=>s.send(JSON.stringify({type:'welcome'})));}});
 const server=http.createServer(transport.handle);server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{transport.dispose();server.close();});
 const post=(body,id)=>fetch('http://127.0.0.1:'+server.address().port,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...(id?{Authorization:'Bearer '+id}:{})},body:JSON.stringify(body)}).then(r=>r.json());
 const opened=await post({join:{type:'join'}});
 socket.send(JSON.stringify({type:'chat',text:'retain me'}));
 for(let i=0;i<1000;i++)socket.send(JSON.stringify({type:'world',epoch:1,parts:[{id:i%80,p:[i,0,0]}],players:[{name:'Test',p:[i,0,0]}]}));
 const result=await post({sequence:1,messages:[]},opened.id);assert.equal(result.closed,undefined);const messages=result.messages.map(JSON.parse);assert.equal(messages.length,2);assert.equal(messages[0].text,'retain me');assert.equal(messages[1].parts.length,80);assert.equal(messages[1].players[0].p[0],999);
 assert.ok(socket.bufferedAmount<65536);assert.deepEqual(await post({sequence:1,messages:[]},opened.id),result);
});

test('slow client polling retains all input and reliable tools, and retries transient HTTP errors with the same sequence',async()=>{
 let begin,finish,seen=[],polls=0;const waiting=new Promise(resolve=>begin=resolve);
 const connection=createGameConnection('wss://unused',{httpOnly:true,WebSocketClass:class{},fetcher:async(_,options)=>{
  const data=JSON.parse(options.body);if(data.join)return Response.json({id:'session',messages:[JSON.stringify({type:'welcome'})]});if(data.close)return Response.json({});
  seen.push(data);if(++polls===1){begin();return new Promise(resolve=>finish=resolve);}
  return Response.json({messages:[]});
 }});
 connection.onopen=()=>connection.send(JSON.stringify({type:'join'}));await waiting;
 for(let i=0;i<40;i++)connection.send(JSON.stringify({type:'input',frames:[{n:i}]}));connection.send(JSON.stringify({type:'tool',op:'equip'}));
 assert.equal(connection.readyState,1);assert.ok(connection.bufferedAmount<5000);finish(Response.json({error:'Temporary gateway failure'},{status:503}));
 await new Promise(resolve=>setTimeout(resolve,180));connection.close();
 assert.deepEqual(seen[1],seen[0]);const batch=seen.find(data=>data.messages.some(raw=>JSON.parse(raw).type==='tool'));
 assert.ok(batch);const inputs=seen.flatMap(data=>data.messages.map(JSON.parse)).filter(m=>m.type==='input');assert.deepEqual(inputs.flatMap(m=>m.frames.map(f=>f.n)),Array.from({length:40},(_,i)=>i));
});

test('verified kaynem12 account has owner admin abilities, while a mismatched name or number does not',async()=>{
 const owner={_id:new ObjectId(),playerId:4,username:'Bustus'},co={_id:new ObjectId(),playerId:72,username:'Kaynem12'},target={_id:new ObjectId(),playerId:80,username:'TestUser'};
 assert.ok(isOwner(co)&&isCoOwner(co));assert.deepEqual(permissionsFor(co),PERMISSIONS);assert.equal(isOwner({...co,playerId:73}),false);assert.equal(isOwner({...co,username:'Fake'}),false);
 assert.ok(isAdminName('Kaynem12'));assert.equal(isAdminName('kaynem12_fake'),false);assert.equal(roleFor('Kaynem12').label,'Co-owner');
 for(const user of [owner,co,target])user.usernameKey=user.username.toLowerCase();
 const db=memoryDatabase({users:[owner,co,target]}),use=(_,cb)=>cb(db),request=body=>new Request('https://epik.test/api/admin/action',{method:'POST',headers:{Origin:'https://epik.test','Content-Type':'application/json'},body:JSON.stringify(body)});
 const result=await handleAdmin(request({action:'permissions',playerId:80,permissions:['ban','kick']}),{},async()=>co,use);
 assert.equal(result.status,200);assert.deepEqual(db.rows.users.find(u=>u.playerId===80).moderation.permissions,['ban','kick']);
 assert.equal((await handleAdmin(request({action:'kick',playerId:4}),{},async()=>co,use)).status,403);
 const me=await (await handleAdmin(new Request('https://epik.test/api/admin/me'),{},async()=>co,use)).json();assert.equal(me.coOwner,true);assert.equal(me.owner,true);
});

test('moderation checks a batch of accounts with one network-ban query and still rejects banned or missing accounts',async()=>{
 const key='a'.repeat(64),users=Array.from({length:24},(_,i)=>({_id:new ObjectId(),playerId:100+i,username:'Player'+i,networkKeys:i===2?[key]:[]}));
 const db=memoryDatabase({users,networkBans:[{_id:'ban',key,expiresAt:null}]}),secret='test-secret-that-is-long-enough-12345';let reads=0;const collection=db.collection.bind(db);db.collection=name=>{if(name==='networkBans')reads++;return collection(name);};
 const ids=[...users.map(u=>String(u._id)),String(new ObjectId())],body=JSON.stringify({ids}),request=new Request('https://epik.test/api/internal/moderation',{method:'POST',headers:await signModerationRequest(secret,body,'status'),body});
 const result=await (await handleModerationStatus(request,{MULTIPLAYER_SECRET:secret},(_,cb)=>cb(db))).json();assert.equal(reads,1);assert.equal(result.accounts[0].banned,false);assert.equal(result.accounts[2].banned,true);assert.equal(result.accounts.at(-1).banned,true);
});
