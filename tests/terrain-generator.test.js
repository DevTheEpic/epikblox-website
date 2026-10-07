import test from 'node:test';
import assert from 'node:assert/strict';
import R from '@dimforge/rapier3d-compat';
import * as T from 'three';
import {generateTerrain,expandTerrainMap,TERRAIN_MATERIALS,cleanTerrainSpec} from '../epikblox-blank/public/procedural-terrain.js';
import {terrainHeightAt,waterDepthAt} from '../epikblox-blank/public/terrain-shape.js';
import {createTerrainWater} from '../epikblox-blank/public/terrain-water.js';
import {createSwimmingMotion} from '../epikblox-blank/public/swimming-motion.js';
import {waterSoundBuffers} from '../epikblox-blank/public/water-audio.js';
import {nightSkyAmount} from '../epikblox-blank/public/day-night-sky.js';
import {Physics} from '../epikblox-blank/public/physics.js';
import {Physics as ServerPhysics} from '../multiplayer-server/physics.js';
import {newBuildWorld,cleanBuildWorld,buildWorldToMap} from '../src/build-model.js';
import {buildChanges,applyBuildChanges,reverseBuildChanges} from '../src/build-operations.js';
const spec=seed=>({version:1,size:3000,cell:12,seed});

test('3000-stud maps repeat exactly by seed, vary by seed, include beaches and all shared materials, and keep spawn dry',()=>{
 const a=generateTerrain(spec(42)),b=generateTerrain(spec(42)),c=generateTerrain(spec(9021));
 assert.deepEqual(a,b);assert.notDeepEqual(a.heights,c.heights);assert.equal(a.columns*a.cell,3000);assert.equal(a.rows*a.cell,3000);
 assert.equal(a.heights.length,251*251);assert.equal(a.materials.length,250*250);assert.equal(terrainHeightAt(a,0,0),0);assert.equal(waterDepthAt(a,0,0),0);
 assert.ok(a.heights.some(h=>h<a.waterLevel-4));assert.ok(a.heights.some(h=>h>60));
 assert.deepEqual(new Set(a.materials),new Set(TERRAIN_MATERIALS));
 for(const bad of [{...spec(2),size:30000},{...spec(2),cell:.1},{...spec(2),seed:-1},{...spec(2),seed:NaN}])assert.throws(()=>cleanTerrainSpec(bad));
});
test('terrain uses a small saved descriptor, survives publish conversion, merges with other bricks, and can undo without deleting teammate edits',()=>{
 const original=newBuildWorld(),generated=cleanBuildWorld({...original,terrain:spec(42)}),edits=buildChanges(original,generated);
 assert.ok(JSON.stringify(generated).length<1000);assert.deepEqual(buildWorldToMap(generated).terrainSpec,spec(42));assert.equal(buildWorldToMap(generated).terrain,undefined);
 const brick={id:'other',name:'Brick',p:[8,1,0],q:[0,0,0,1],s:[2,2,2],shape:1,color:'#ff0000',surface:'smooth'};
 const changed=applyBuildChanges({...original,parts:[...original.parts,brick]},edits),restored=applyBuildChanges(changed,reverseBuildChanges(edits));
 assert.equal(changed.terrain.seed,42);assert.ok(restored.parts.some(p=>p.id==='other'));assert.equal(restored.terrain,undefined);
 assert.throws(()=>applyBuildChanges({...generated,terrain:spec(6)},edits),/terrain/);
});
test('native full-size terrain collision matches rendering and keeps players, terrain collider and held movement when bricks change',async()=>{
 await R.init();const map=expandTerrainMap(buildWorldToMap({...newBuildWorld(),terrain:spec(42)})),physics=new Physics(R,map),actor=physics.add('test');
 try{
  for(const [x,z] of [[100.5,203.7],[-620.1,83.2],[546.3,902.8],[-801.6,-790.8]]){
   const hit=physics.ray({x,y:250,z},{x:0,y:-1,z:0},350,null);assert.ok(Math.abs(250-hit.timeOfImpact-terrainHeightAt(map.terrain,x,z))<.001);
  }
  physics.input(actor,{x:1,z:0});physics.step();const terrain=physics.terrain,body=actor.body,position=body.translation();
  physics.replaceMap({...map,parts:[...map.parts,{solid:true,anchored:true,shape:1,s:[3,2,3],p:[12,1,0],q:[0,0,0,1]}]});
  assert.equal(physics.terrain,terrain);assert.equal(physics.players.get('test').body,body);assert.equal(actor.input.x,1);
  physics.step();assert.ok(body.translation().x>position.x);
 }finally{physics.dispose();}
});
test('client and server swim with buoyancy, walk animation, vertical control, collision and identical snapshots',async()=>{
 await R.init();const map={spawns:[[0,3,0]],parts:[],terrain:{origin:[-60,-60],cell:12,columns:10,rows:10,heights:new Float32Array(121).fill(-14),materials:new Array(100).fill('sand'),waterLevel:0,bottom:-20,classicMaterials:true}};
 const a=new Physics(R,map),b=new ServerPhysics(R,map),pa=a.add('player',[0,-4,0]),pb=b.add('player',[0,-4,0]);
 try{
  for(let i=0;i<180;i++){const input={x:i<120?.4:0,z:0,j:i===90};a.input(pa,input);b.input(pb,input);a.step();b.step();}
  assert.deepEqual(a.snapshot(pa),b.snapshot(pb));assert.equal(pa.inWater,true);assert.equal(pa.swimming,true);assert.ok(Math.abs(pa.body.translation().y+3.2)<.15);assert.ok(pa.body.translation().x>8);
  a.input(pa,{x:1,z:0});a.step();assert.equal(pa.state,'Walk');assert.equal(a.snapshot(pa).swimming,true);
  a.place(pa,[0,3,0]);assert.equal(pa.inWater,false);
 }finally{a.dispose();b.dispose();}
});
test('swimming uses bounded spherical joints and restores the animated bones and tool shoulder on exit',async()=>{
 await R.init();const model=new T.Group(),bones=['LeftShoulder','RightShoulder','LeftHip','RightHip'].map(name=>{const bone=new T.Bone();bone.name=name;model.add(bone);return bone;});
 const rig=createSwimmingMotion(R,model),originals=bones.map(b=>b.quaternion.clone());
 try{
  for(let i=0;i<300;i++){rig.beforeAnimation();rig.update(1/60,true,11,true);for(const bone of bones)assert.ok(bone.quaternion.toArray().every(Number.isFinite));}
  assert.deepEqual(bones[1].quaternion.toArray(),originals[1].toArray());assert.ok(bones.some(b=>b.quaternion.angleTo(new T.Quaternion())>.02));
  rig.beforeAnimation();for(let i=0;i<120;i++){rig.update(1/60,false);rig.beforeAnimation();}
  for(const [i,bone] of bones.entries())assert.deepEqual(bone.quaternion.toArray(),originals[i].toArray());
 }finally{rig.dispose();}
});
test('water geometry stops at the shore, stays horizontal, has animated-wave uniforms and releases its reflection target',()=>{
 const t={origin:[0,0],cell:12,columns:1,rows:1,heights:[-5,5,-5,5],materials:['sand'],waterLevel:0,bottom:-10},water=createTerrainWater(t);
 try{water.mesh.updateMatrixWorld();const p=water.mesh.geometry.attributes.position,point=new T.Vector3();for(let i=0;i<p.count;i++){point.fromBufferAttribute(p,i).applyMatrix4(water.mesh.matrixWorld);assert.ok(point.x<=6.001);assert.ok(Math.abs(point.y-.025)<.001);}
  water.update(.5);assert.equal(water.mesh.material.uniforms.time.value,.5);assert.equal(water.mesh.material.transparent,true);
 }finally{water.dispose();}
});
test('water buffers are finite, non-silent, have soft loop edges, and night blend fades continuously through dusk',()=>{
 const context={sampleRate:12000,createBuffer(channels,count,rate){const samples=new Float32Array(count);return {duration:count/rate,getChannelData:()=>samples};}},buffers=waterSoundBuffers(context);
 for(const buffer of Object.values(buffers)){const data=buffer.getChannelData(0);assert.ok(data.some(v=>Math.abs(v)>.04));assert.ok(data.every(v=>Number.isFinite(v)&&Math.abs(v)<=1));assert.ok(Math.abs(data[0])<.005);assert.ok(Math.abs(data.at(-1))<.02);}
 assert.equal(nightSkyAmount(0),1);assert.equal(nightSkyAmount(1),0);assert.ok(nightSkyAmount(.3)>nightSkyAmount(.6));assert.ok(nightSkyAmount(.3)<1);
});
