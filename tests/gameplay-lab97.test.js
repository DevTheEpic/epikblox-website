import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as T from 'three';
import {transform} from 'esbuild';
import {handleGameplayLab97} from '../src/gameplay-lab97.js';
import {patchGameplayLab97} from '../src/game-feel97.js';
import {cameraRecovery97} from '../epikblox-blank/public/gameplay-feel97.js';

const owner={playerId:4,username:'Bustus',data:{equippedItems:[],ownedItems:[]}};
const req=path=>new Request('https://epik.test/api/gameplay-lab97'+path);
test('private lab checks the actual account on every route and never caches personal responses',async()=>{
 let bundleReads=0;const options={getBundle:()=>{bundleReads++;throw Error('Unexpected read');}};
 for(const path of ['', '/session','/client.js?mode=checkpoint']){
  for(const [user,status] of [[null,401],[{...owner,playerId:5},403],[{...owner,username:'someone'},403],[{...owner,networkBan:{}},403]]){
   const r=await handleGameplayLab97(req(path),{},async()=>user,options);assert.equal(r.status,status);assert.match(r.headers.get('cache-control'),/private, no-store/);
  }
 }
 assert.equal(bundleReads,0);
 const session=await handleGameplayLab97(req('/session'),{},async()=>owner);
 const body=await session.json();assert.equal(body.user.username,'Bustus');assert.ok(body.map.parts.length>30);assert.ok(body.map.lab97.stations.length>10);
 const html=await handleGameplayLab97(req(''),{},async()=>owner);assert.equal(html.status,200);assert.match(await html.text(),/Local movement test/);
 assert.equal((await handleGameplayLab97(new Request(req(''),{method:'POST'}),{},async()=>owner)).status,405);
 assert.equal(await handleGameplayLab97(new Request('https://epik.test/game.js'),{},async()=>owner),null);
});
test('lab adapter accepts the actual current transformed engine and fails closed on source changes',async()=>{
 const current=await fs.readFile(new URL('../qa/gameplay97-live.js',import.meta.url),'utf8');
 const env={};
 for(const mode of ['baseline','checkpoint']){
  const source=patchGameplayLab97(current,{mode});await transform(source,{loader:'js'});
  assert.match(source,/n=false/);assert.equal(current.includes('lab97:'),false);
 }
 assert.throws(()=>patchGameplayLab97(current.replace('scene:m,skyScene:x,renderer:_','different')),/source changed/);
 const r=await handleGameplayLab97(req('/client.js?mode=checkpoint'),{},async()=>owner,{getBundle:async()=>new Response('changed engine')});assert.equal(r.status,503);
 assert.equal((await handleGameplayLab97(req('/client.js?mode=unknown'),env,async()=>owner)).status,400);
});
test('camera recovery limits only outward obstruction release, keeps inward collision, rotation, zoom and teleport immediate',()=>{
 let obstacle=2;const head=new T.Vector3(),desired=new T.Vector3(0,0,-12),out=new T.Vector3();
 const resolve=cameraRecovery97((h,d,o)=>o.copy(d).sub(h).setLength(Math.min(obstacle,d.distanceTo(h))).add(h));
 resolve(head,desired,out,1/60);assert.equal(out.length(),2);
 obstacle=Infinity;resolve(head,desired,out,1/60);assert.ok(Math.abs(out.length()-2.4)<1e-8);
 desired.set(12,0,0);resolve(head,desired,out,1/60);assert.equal(out.z,0);assert.ok(out.x>2.4&&out.x<=2.81);
 obstacle=1;resolve(head,desired,out,1/60);assert.equal(out.length(),1);
 obstacle=Infinity;desired.set(6,0,0);resolve(head,desired,out,1/60);assert.equal(out.length(),6);
 head.set(10,0,0);desired.set(22,0,0);resolve(head,desired,out,1/60);assert.equal(out.distanceTo(head),12);
 desired.copy(head).add(new T.Vector3(0,0,.05));resolve(head,desired,out,1/60);assert.ok(out.distanceTo(head)<.051);
});
