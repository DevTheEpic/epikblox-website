import test from 'node:test';
import assert from 'node:assert/strict';
import R from '@dimforge/rapier3d-compat';
import * as T from 'three';
import {generateTerrain,expandTerrainMap,TERRAIN_MATERIALS,cleanTerrainSpec} from '../epikblox-blank/public/procedural-terrain.js';
import {terrainHeightAt,waterDepthAt,iterateTerrainFaces,iterateWaterTriangles} from '../epikblox-blank/public/terrain-shape.js';
import {createTerrainWater} from '../epikblox-blank/public/terrain-water.js';
import {addClassicTerrain} from '../epikblox-blank/public/terrain-view.js';
import {createSwimmingMotion} from '../epikblox-blank/public/swimming-motion.js';
import {nightSkyAmount} from '../epikblox-blank/public/day-night-sky.js';
import {Physics} from '../epikblox-blank/public/physics.js';
import {Physics as ServerPhysics} from '../multiplayer-server/physics.js';
import {newBuildWorld,cleanBuildWorld,buildWorldToMap} from '../src/build-model.js';
import {buildChanges,applyBuildChanges,reverseBuildChanges} from '../src/build-operations.js';
const spec=seed=>({version:2,size:3000,cell:4,seed});

test('3000-stud maps match Terrain Test four-stud wedges, use only grass, sand and rock, repeat by seed, and keep spawn dry',()=>{
 const a=generateTerrain(spec(42)),b=generateTerrain(spec(42)),c=generateTerrain(spec(9021));
 assert.deepEqual(a,b);assert.notDeepEqual(a.heights,c.heights);assert.equal(a.columns*a.cell,3000);assert.equal(a.rows*a.cell,3000);
 assert.equal(a.heights.length,751*751);assert.equal(a.materials.length,750*750);assert.equal(terrainHeightAt(a,0,0),0);assert.equal(waterDepthAt(a,0,0),0);
 assert.equal(a.cell,4);assert.ok(a.heights.every(h=>h%4===0));
 for(let j=0;j<751;j++)for(let i=0;i<751;i++){const k=j*751+i;if(i)assert.ok(Math.abs(a.heights[k]-a.heights[k-1])<=4);if(j)assert.ok(Math.abs(a.heights[k]-a.heights[k-751])<=4);}
 assert.ok(a.heights.some(h=>h<a.waterLevel-4));assert.ok(a.heights.some(h=>h>60));
 assert.deepEqual(new Set(a.materials),new Set(TERRAIN_MATERIALS));
 assert.deepEqual(cleanTerrainSpec({version:1,size:3000,cell:12,seed:42}),{version:1,size:3000,cell:12,seed:42},'existing saved maps remain readable');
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
test('swimming uses bounded poses and restores the animated bones and tool shoulder on exit',async()=>{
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
test('night blend fades continuously through dusk',()=>{
 assert.equal(nightSkyAmount(0),1);assert.equal(nightSkyAmount(1),0);assert.ok(nightSkyAmount(.3)>nightSkyAmount(.6));assert.ok(nightSkyAmount(.3)<1);
});
for(const reflectionFPS of [0,15])test('water mirrors the map and sky with '+(reflectionFPS?'bounded Build reflection updates':'immediate moving-camera updates'),()=>{
 const terrain={origin:[0,0],cell:4,columns:1,rows:1,heights:[-4,-4,-4,-4],materials:['sand'],waterLevel:0,bottom:-8},skyScene=new T.Scene(),scene=new T.Scene(),water=createTerrainWater(terrain,{skyScene,reflectionFPS});
 const camera=new T.PerspectiveCamera(60,16/9,.1,1000);camera.position.set(2,10,2);camera.lookAt(2,0,2);camera.updateMatrixWorld();scene.add(water.mesh);scene.updateMatrixWorld();
 const calls=[],renderer={autoClear:false,xr:{enabled:true},shadowMap:{autoUpdate:true},state:{buffers:{depth:{setMask(){}}}},getDrawingBufferSize:out=>out.set(1280,720),getRenderTarget:()=>null,setRenderTarget(){},clear(){},render(world,view){calls.push({world,y:view.position.y,hidden:!water.mesh.visible});}};
 try{
  water.mesh.onBeforeRender(renderer,scene,camera);assert.deepEqual(calls.map(c=>c.world),[skyScene,scene]);assert.ok(calls.every(c=>Math.abs(c.y+9.95)<.001&&c.hidden));
  assert.equal(renderer.autoClear,false);assert.equal(renderer.xr.enabled,true);assert.equal(renderer.shadowMap.autoUpdate,true);assert.equal(water.mesh.getRenderTarget().width,768);assert.equal(water.mesh.getRenderTarget().height,432);
  water.mesh.onBeforeRender(renderer,scene,camera);assert.equal(calls.length,2);
  camera.position.x+=1;camera.updateMatrixWorld();water.mesh.onBeforeRender(renderer,scene,camera);
  if(reflectionFPS){assert.equal(calls.length,2);water.update(1/reflectionFPS);water.mesh.onBeforeRender(renderer,scene,camera);}
  assert.equal(calls.length,4,'reflection resumes within its frame budget');
  camera.position.y=-1;water.mesh.onBeforeRender(renderer,scene,camera);assert.equal(water.mesh.material.uniforms.reflected.value,0);
 }finally{water.dispose();}
});
test('flat terrain merging preserves coverage and wedge heights, and water excludes raised cells',()=>{
 const t={origin:[0,0],cell:4,columns:6,rows:1,heights:[0,0,0,0,4,4,4,0,0,0,0,4,4,4],materials:['grass','grass','grass','grass','rock','rock'],waterLevel:2,bottom:-8,heightfield:true};
 const land=[...iterateTerrainFaces(t,{mergeFlat:true})].filter(f=>f.material!=='side');
 assert.equal(land.length,6,'three flat cells share a rectangle, slope stays a wedge, and rock cells merge separately');
 let area=0;for(const f of land){const [a,b,c]=f.points;area+=Math.abs((b[0]-a[0])*(c[2]-a[2])-(b[2]-a[2])*(c[0]-a[0]))/2;for(const p of f.points)assert.equal(p[1],terrainHeightAt(t,p[0],p[2]));}
 assert.equal(area,96);
 for(const tri of iterateWaterTriangles(t))for(const p of tri){assert.ok(p[0]<=14);assert.ok(Math.abs(p[1]-2.025)<1e-9);}
});
test('generated terrain uses Terrain Test textures and indexed geometry while preserving faceted shading',async t=>{
 const loaded=[];t.mock.method(T.TextureLoader.prototype,'loadAsync',async url=>{loaded.push(url);return new T.Texture();});
 const terrain={origin:[0,0],cell:4,columns:2,rows:1,heights:[4,4,4,4,4,4],materials:['grass','sand'],waterLevel:0,bottom:-8,heightfield:true},scene=new T.Scene(),view=await addClassicTerrain(scene,terrain);
 try{
  assert.deepEqual(new Set(loaded),new Set(['/assets/terrain/grassTop.png','/assets/terrain/sandTop.png','/assets/terrain/grassSide.png','/textures/2013/water-normal-atlas.png?v=1']));
  for(const mesh of view.surfaces){assert.ok(mesh.geometry.index);assert.equal(mesh.material.flatShading,true);assert.equal(mesh.material.map.colorSpace,T.SRGBColorSpace);assert.ok(mesh.geometry.attributes.normal.array.every(Number.isFinite));}
 }finally{view.dispose();}
});
