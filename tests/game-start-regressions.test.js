import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import * as T from 'three';
import {warmRenderer} from '../epikblox-blank/public/render-warmup.js';

test('a stalled GPU warm-up releases the loading camera and cleans up even if compilation finishes later',async()=>{
 const scene=new T.Scene(),sky=new T.Scene(),camera=new T.Camera(),preview=new T.Group(),shield=new T.Group();
 shield.userData.spawnShield=true;shield.visible=false;scene.add(shield);
 const oldTarget={},mesh={perObjectFrustumCulled:false},resolvers=[];let target=oldTarget,renders=0;
 const renderer={autoClear:false,getRenderTarget:()=>target,setRenderTarget:t=>{target=t;},compileAsync:()=>new Promise(resolve=>resolvers.push(resolve)),render:()=>{renders++;}};
 assert.equal(await warmRenderer(renderer,scene,sky,camera,{meshes:[mesh]},{preview:()=>preview},()=>{},{timeoutMs:10}),false);
 assert.equal(preview.parent,null);assert.equal(shield.visible,false);assert.equal(target,oldTarget);
 assert.equal(mesh.perObjectFrustumCulled,false);assert.equal(renderer.autoClear,false);assert.equal(renders,0);
 resolvers.forEach(resolve=>resolve());await new Promise(resolve=>setImmediate(resolve));
 assert.equal(renders,0);assert.equal(target,oldTarget);
});

test('a driver compilation error does not prevent the game from starting',async t=>{
 t.mock.method(console,'warn',()=>{});
 const scene=new T.Scene(),preview=new T.Group();let target=null;
 const renderer={autoClear:true,getRenderTarget:()=>target,setRenderTarget:t=>{target=t;},compileAsync:()=>Promise.reject(Error('GPU compile unavailable')),render:()=>assert.fail('skip prewarming')};
 assert.equal(await warmRenderer(renderer,scene,new T.Scene(),new T.Camera(),{meshes:[]},{preview:()=>preview},()=>{}),false);
 assert.equal(preview.parent,null);assert.equal(target,null);
});

const game=await readFile(new URL('../epikblox-blank/public/game.js',import.meta.url),'utf8');
const welcomeHandler=game.slice(game.indexOf('      connection.onmessage=event=>{'),game.indexOf('      connection.onclose=event=>{'));
for(const adminFailure of [false,true])test('welcome activates the local player without waiting for animation frames'+(adminFailure?' despite an optional admin UI failure':''),()=>{
 const state={ready:false,placed:false},connection={close:()=>assert.fail('valid join must stay open')};
 const context={connection,socket:connection,stopped:false,welcomed:false,VERSION:13,gameId:'crossroads',editor:false,
  joined:false,accountPaused:false,options:{},selfId:null,sequence:1,lastAcknowledged:0,pending:[],history:new Map(),remotes:new Map(),
  worldState(){},reconcile(){state.placed=true;},resetInput(){},clearTimeout(){},deadline:1,directJoin:{welcome(){}},joinRetry:{welcome(){}},
  camera:{},player:{},local:{headPoint:{}},enterPlayerCamera(){state.camera=true;},previous:0,remaining:0,frame(){},renderLoop:{start(){state.loop=true;}},
  controls:{enabled:false},loading:{ready(){assert.equal(state.placed,true);state.ready=true;}},
  samplingAllowed:false,adminPanel:null,prepareSampling(){},createAdminPanel(){if(adminFailure)throw Error('Optional UI failed');return {};},
  receivePlayer(){},removeRemote(){},performance:{now:()=>1},console:{error(){}},
  requestAnimationFrame:()=>assert.fail('join must not depend on another animation frame')};
 vm.runInNewContext(welcomeHandler,context);
 connection.onmessage({data:JSON.stringify({type:'welcome',version:13,gameId:'crossroads',id:'self',admin:adminFailure,world:{},players:[{id:'self'}]})});
 assert.equal(state.ready,true);assert.equal(context.joined,true);assert.equal(context.welcomed,true);assert.equal(context.controls.enabled,true);assert.equal(state.camera,true);assert.equal(state.loop,true);
});
