import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import * as T from 'three';
import {containingModelParts,pointInsidePart} from '../epikblox-blank/public/inside-models.js';
import {createHTTPTransport} from '../multiplayer-server/http-transport.js';
import {createGameConnection} from '../epikblox-blank/public/game-connection.js';
import {handleGameTransport} from '../src/game-transport.js';
import {bodyUV} from '../epikblox-blank/public/software-avatar.js';
import {createFirstPersonToolView} from '../epikblox-blank/public/first-person-tools.js';

test('only the containing model is hidden, including rotated and moving parts; surfaces are outside',()=>{
 const brick=(p,group)=>({p,q:[0,0,0,1],s:[2,2,2],shape:1,alpha:1,group});
 const map={parts:[brick([0,0,0],'Hat'),brick([10,0,0],'Hat'),brick([0,0,0],'Separate'),brick([3,0,0],'Wall')]};
 assert.deepEqual([...containingModelParts(map,[{x:0,y:0,z:0}])],[0,1,2]);
 assert.equal(pointInsidePart({x:1,y:0,z:0},map.parts[0]),false);
 const rotated={...brick([0,0,0]),s:[6,2,2],q:[0,Math.sin(Math.PI/4),0,Math.cos(Math.PI/4)]};
 assert.equal(pointInsidePart({x:0,y:0,z:2},rotated),true);assert.equal(pointInsidePart({x:2,y:0,z:0},rotated),false);
 assert.deepEqual([...containingModelParts({parts:[map.parts[0]]},[{x:0,y:0,z:0}],new Map([[0,{position:new T.Vector3(10,0,0),rotation:new T.Quaternion()}]]))],[]);
});

test('first person keeps tool geometry and animated grip without copying the avatar arm or accessories',()=>{
 const root=new T.Group(),model=new T.Group(),hand=new T.Bone(),tool=new T.Group(),arm=new T.Mesh(new T.BoxGeometry(),new T.MeshBasicMaterial());
 root.position.set(12,3,7);hand.name='RightShoulder';root.add(model);model.add(hand,arm);hand.add(tool);tool.userData.gameTool=true;
 const source=new T.Mesh(new T.BoxGeometry(),new T.MeshBasicMaterial());tool.add(source);source.position.set(1,2,3);
 const view=createFirstPersonToolView(new T.PerspectiveCamera()),actor={root,model,tool,parts:{rightarm:arm}};let scene;
 const renderer={autoClear:true,clearDepth(){},render(value){scene=value;}};
 view.update(actor,true);view.render(renderer);const holder=scene.getObjectByName('FirstPersonTools');assert.equal(holder.children.length,1);assert.deepEqual(holder.children[0].matrix.elements,source.matrixWorld.elements);
 hand.position.y+=2;view.update(actor,true);assert.deepEqual(holder.children[0].matrix.elements,source.matrixWorld.elements);
 view.update(actor,false);assert.equal(holder.visible,false);view.dispose();
});

test('software clothing face coordinates preserve front, back and side orientation',()=>{
 assert.deepEqual(bodyUV({x:.5,y:.5,z:.5},0),[1,0]);assert.deepEqual(bodyUV({x:.5,y:.5,z:.5},1),[0,0]);
 assert.deepEqual(bodyUV({x:0,y:0,z:.5},2),[1,.5]);assert.deepEqual(bodyUV({x:0,y:0,z:.5},3),[0,.5]);
});

test('HTTPS game fallback joins the same message handler; batches are authenticated and replay-safe',async t=>{
 const origin='https://epik.test';let messages=0,connections=0;
 const transport=createHTTPTransport({origin,verifyJoin:data=>{if(data.token!=='valid-test-ticket')throw Error();},connect:socket=>{connections++;socket.on('message',raw=>{const message=JSON.parse(raw);if(message.type==='join')socket.send(JSON.stringify({type:'welcome',equippedItems:['test-shirt']}));else{messages++;socket.send(JSON.stringify({type:'echo',number:messages}));}});}});
 const server=http.createServer((req,res)=>transport.handle(req,res));server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{transport.dispose();server.close();});
 const url='http://127.0.0.1:'+server.address().port;
 const post=(data,id,from=origin)=>fetch(url,{method:'POST',headers:{Origin:from,'Content-Type':'application/json',...(id?{Authorization:'Bearer '+id}:{})},body:JSON.stringify(data)});
 assert.equal((await post({join:{type:'join',token:'wrong'}})).status,403);assert.equal(connections,0);
 assert.equal((await post({join:{type:'join',token:'valid-test-ticket'}},null,'https://wrong.test')).status,403);
 const open=await (await post({join:{type:'join',token:'valid-test-ticket'}})).json();assert.match(open.id,/^[A-Za-z0-9_-]{43}$/);assert.equal(JSON.parse(open.messages[0]).type,'welcome');
 assert.equal((await post({sequence:1,messages:[]})).status,401);
 const batch={sequence:1,messages:[JSON.stringify({type:'input'})]};const first=await (await post(batch,open.id)).json(),again=await (await post(batch,open.id)).json();assert.deepEqual(first,again);assert.equal(messages,1);
 assert.equal((await post({sequence:9,messages:[]},open.id)).status,400);
 const socket=createGameConnection('wss://unused.test',{WebSocketClass:class{constructor(){throw Error('Blocked');}},fetcher:(_,options)=>fetch(url,{...options,headers:{...options.headers,Origin:origin}})});
 const welcome=new Promise((resolve,reject)=>{socket.onopen=()=>socket.send(JSON.stringify({type:'join',token:'valid-test-ticket',version:11}));socket.onmessage=e=>resolve(JSON.parse(e.data));socket.onerror=reject;});
 assert.equal((await welcome).type,'welcome');assert.equal(connections,2);socket.close();
});

test('the same-origin game relay rejects cross-origin requests and never accepts an arbitrary server URL',async()=>{
 const origin='https://epik.test';
 const bad=new Request(origin+'/api/game-transport',{method:'POST',headers:{Origin:'https://other.test','Content-Type':'application/json'},body:'{}'});
 assert.equal((await handleGameTransport(bad,{MULTIPLAYER_URL:'wss://allowed.test'})).status,403);
});
