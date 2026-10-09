import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {watchDirectJoin,shouldFallbackToHTTP} from '../epikblox-blank/public/join-retry.js';
import {createGameConnection} from '../epikblox-blank/public/game-connection.js';
import {handleGameTransport} from '../src/game-transport.js';
import {createHTTPTransport} from '../multiplayer-server/http-transport.js';
import {createEpikCola} from '../epikblox-blank/public/epikcola.js';
import {createCombatView} from '../epikblox-blank/public/combat-view.js';

const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));

test('delayed HTTPS polls retain every numbered movement frame', {timeout:3000},async t=>{
 let release,started,delivered;const received=[];
 const pending=new Promise(resolve=>started=resolve),done=new Promise(resolve=>delivered=resolve);
 const client=createGameConnection('wss://unused',{httpOnly:true,fetcher:async(_,options)=>{
  const body=JSON.parse(options.body);
  if(body.join)return Response.json({id:'test-session',messages:[JSON.stringify({type:'welcome'})]});
  if(body.close)return Response.json({messages:[]});
  if(body.sequence===1){started();await new Promise(resolve=>release=resolve);}
  for(const raw of body.messages)for(const frame of JSON.parse(raw).frames||[])received.push(frame.n);
  if(received.length===72)delivered();
  return Response.json({messages:[]});
 }});t.after(()=>client.close());client.onopen=()=>client.send(JSON.stringify({type:'join',token:'test-only'}));
 await pending;
 for(let batch=0;batch<12;batch++)client.send(JSON.stringify({type:'input',frames:Array.from({length:6},(_,i)=>({n:batch*6+i+1,x:1,z:0,j:false}))}));
 release();await done;assert.deepEqual(received,Array.from({length:72},(_,i)=>i+1));
});

test('a silent proxy socket releases its join once; welcomed and disposed native sockets stay on Render',async()=>{
 let fallbacks=0,closes=0;
 const socket={close(){closes++;}},guard=watchDirectJoin(socket,()=>fallbacks++,{timeoutMs:10});
 await wait(30);guard.fail();assert.equal(fallbacks,1);assert.equal(closes,1);
 for(const stop of ['welcome','dispose']){
  const healthy=watchDirectJoin(socket,()=>fallbacks++,{timeoutMs:10});healthy[stop]();healthy.fail();await wait(20);
 }
 assert.equal(fallbacks,1);assert.equal(closes,1);
 const error=watchDirectJoin(socket,()=>fallbacks++,{timeoutMs:100});error.fail();error.fail();
 assert.equal(fallbacks,2);assert.equal(closes,2);
 assert.equal(shouldFallbackToHTTP({code:1000}),true);
 assert.equal(shouldFallbackToHTTP({code:1000},{welcomed:true}),false);
 for(const code of [1008,4001,4002,4003,4004,1013])assert.equal(shouldFallbackToHTTP({code}),false);
});

test('a proxy stripping Authorization and corrupting a poll still joins and applies input exactly once', {timeout:5000},async t=>{
 const origin='https://epik.test';let inputs=0,corrupted=false,closedResolve;const batches=[];
 const closed=new Promise(resolve=>closedResolve=resolve);
 const transport=createHTTPTransport({origin,verifyJoin:join=>{assert.equal(join.token,'signed-test-ticket');},connect:socket=>socket.on('message',raw=>{
  const message=JSON.parse(raw);
  if(message.type==='join')socket.send(JSON.stringify({type:'welcome'}));
  else{inputs++;socket.send(JSON.stringify({type:'world',moved:inputs}));}
 })});
 const server=http.createServer(transport.handle);server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>{transport.dispose();server.close();});
 const upstream='http://127.0.0.1:'+server.address().port;
 const browserSocket=globalThis.WebSocket;globalThis.WebSocket=undefined;
 let client;
 try{client=createGameConnection('wss://render.example',{httpOnly:true,fetcher:async(path,options)=>{
  const headers=new Headers(options.headers);headers.delete('Authorization');headers.set('Origin',origin);
  const data=JSON.parse(options.body);if(data.sequence)batches.push(data);
  const response=await handleGameTransport(new Request(origin+path,{...options,headers}),{MULTIPLAYER_URL:'wss://render.example'},(_,forward)=>fetch(upstream,forward));
  if(data.close)closedResolve();
  if(data.sequence===1&&!corrupted){corrupted=true;await response.body.cancel();return new Response('<html>Proxy gateway</html>',{headers:{'Content-Type':'text/html'}});}
  return response;
 }});}finally{globalThis.WebSocket=browserSocket;}
 t.after(()=>client.close());
 const moved=await new Promise((resolve,reject)=>{
  client.onerror=reject;client.onopen=()=>client.send(JSON.stringify({type:'join',token:'signed-test-ticket'}));
  client.onmessage=event=>{const data=JSON.parse(event.data);if(data.type==='welcome')client.send(JSON.stringify({type:'input'}));if(data.type==='world')resolve(data.moved);};
 });
 assert.equal(moved,1);assert.equal(inputs,1);assert.equal(client.readyState,1);
 assert.deepEqual(batches[1],batches[0]);assert.match(batches[0].session,/^[A-Za-z0-9_-]{43}$/);
 client.close();await closed;
});

test('the relay rejects malformed or conflicting body credentials and cross-origin requests',async()=>{
 const origin='https://epik.test',a='a'.repeat(43),b='b'.repeat(43);
 for(const [session,authorization] of [['invalid',undefined],[a,'Bearer '+b],[null,undefined]]){
  const response=await handleGameTransport(new Request(origin+'/api/game-transport',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...(authorization?{Authorization:authorization}:{})},body:JSON.stringify({session,sequence:1,messages:[]})}),{MULTIPLAYER_URL:'wss://render.example'},()=>assert.fail('Invalid credentials must not be forwarded'));
  assert.equal(response.status,401);
 }
 const response=await handleGameTransport(new Request(origin+'/api/game-transport',{method:'POST',headers:{Origin:'https://other.test','Content-Type':'application/json'},body:JSON.stringify({session:a})}),{MULTIPLAYER_URL:'wss://render.example'},()=>assert.fail('Cross-origin requests must not be forwarded'));
 assert.equal(response.status,403);
});

test('cola loads and equips without waiting for blocked sounds, and late models are freed after leaving',async t=>{
 let release;const pending=new Promise(resolve=>release=resolve);
 t.mock.method(T.AudioLoader.prototype,'loadAsync',()=>new Promise(()=>{}));
 const model=new T.Group(),mesh=new T.Mesh(new T.BoxGeometry(),new T.MeshPhongMaterial());model.add(mesh);
 t.mock.method(GLTFLoader.prototype,'loadAsync',async()=>({scene:model}));
 const cola=createEpikCola({listener:{}});assert.equal(typeof cola.sync,'function');await cola.ready;
 const avatar=new T.Group(),bone=new T.Bone();bone.name='RightShoulder';avatar.add(bone);
 const actor={model:avatar,actions:{ToolHold:{getClip:()=>({tracks:[{name:'RightShoulder.quaternion',values:[0,0,0,1]}]})}}};
 cola.sync(actor,{equipped:12,epikColaAllowed:true});assert.ok(bone.getObjectByName('EpikCola'));cola.destroy();assert.equal(bone.children.length,0);
 let freed=0;const late=new T.Group(),lateMesh=new T.Mesh(new T.BoxGeometry(),new T.MeshPhongMaterial());late.add(lateMesh);
 lateMesh.geometry.addEventListener('dispose',()=>freed++);lateMesh.material.addEventListener('dispose',()=>freed++);
 t.mock.method(GLTFLoader.prototype,'loadAsync',()=>pending);
 const gone=createEpikCola({listener:{}});gone.destroy();release({scene:late});await gone.ready;assert.equal(freed,2);
});

test('weapon visuals are usable while optional audio requests remain blocked',async t=>{
 t.mock.method(GLTFLoader.prototype,'loadAsync',async()=>{const scene=new T.Group();scene.add(new T.Mesh(new T.BoxGeometry(),new T.MeshPhongMaterial()));return {scene};});
 t.mock.method(T.TextureLoader.prototype,'loadAsync',async()=>new T.Texture());
 t.mock.method(globalThis,'fetch',async url=>{
  if(String(url).endsWith('.wav'))return new Promise(()=>{});
  if(String(url).endsWith('superball.json'))return Response.json({size:[2,2,2],color:'#c4281c',name:'Ball',reflectance:.2,sound:'SuperballBoing.wav'});
  return Response.json({positions:[0,0,0,1,0,0,0,1,0],normals:[0,0,1,0,0,1,0,0,1],uv:[0,0,1,0,0,1]});
 });
 const view=await Promise.race([createCombatView({scene:new T.Scene(),physics:{map:{tools:[1,2,3,5,6,7]}},listener:{context:{state:'suspended'}},environment:new T.CubeTexture(),getActor:()=>null}),wait(200).then(()=>{throw Error('Sounds held up the playable weapon models');})]);
 const preview=view.preview();assert.equal(preview.children.length,13);assert.ok(preview.children.slice(0,3).every(mesh=>mesh.isMesh));assert.ok(preview.children.slice(4,7).every(mesh=>mesh.isMesh));
 view.reset();preview.traverse(mesh=>{if(mesh.isMesh){mesh.geometry.dispose();mesh.material.dispose();}});
});

test('a lost HTTPS join response is retried with one session and one ticket consumption',async t=>{
 const origin='https://epik.test';let joined=0,requests=0;
 const transport=createHTTPTransport({origin,verifyJoin:join=>{if(join.token!=='lost-response-ticket')throw Error();},connect:socket=>socket.on('message',raw=>{
  if(JSON.parse(raw).type==='join'){joined++;socket.send(JSON.stringify({type:'welcome',id:7}));}
 })});
 const server=http.createServer(transport.handle);server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>{transport.dispose();server.close();});
 const connection=createGameConnection('wss://unused',{httpOnly:true,fetcher:async(path,options)=>{
  const response=await fetch('http://127.0.0.1:'+server.address().port,{...options,headers:{...options.headers,Origin:origin}});
  if(JSON.parse(options.body).join&&++requests===1){await response.body.cancel();return new Response('<html>Lost response</html>',{headers:{'Content-Type':'text/html'}});}
  return response;
 }});
 t.after(()=>connection.close());
 const welcome=await new Promise((resolve,reject)=>{connection.onerror=reject;connection.onopen=()=>connection.send(JSON.stringify({type:'join',token:'lost-response-ticket'}));connection.onmessage=e=>resolve(JSON.parse(e.data));});
 assert.equal(welcome.type,'welcome');assert.equal(joined,1);assert.equal(requests,2);assert.equal(transport.size,1);
});

test('proxy transport preference expires and denied storage cannot break a game join',async()=>{
 const {prefersHTTPS,rememberHTTPS}=await import('../epikblox-blank/public/join-retry.js');
 const values=new Map(),storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)};
 assert.equal(prefersHTTPS(storage,1000),false);rememberHTTPS(storage,1000);
 assert.equal(prefersHTTPS(storage,299999),true);assert.equal(prefersHTTPS(storage,301001),false);
 const denied={getItem(){throw Error('Blocked');},setItem(){throw Error('Blocked');}};
 assert.equal(prefersHTTPS(denied),false);assert.doesNotThrow(()=>rememberHTTPS(denied));
});
