import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import R from '@dimforge/rapier3d-compat';
import {Physics} from '../epikblox-blank/public/physics.js';
import {pickBuildWorld,pickTerrainGrid,latestPointerUpdate} from '../src/build-picking.js';
import {buildWorldToMap,newBuildWorld} from '../src/build-model.js';
await R.init();

test('picking uses the physics index with 1500 bricks and can exclude a dragged brick',()=>{
  const world=newBuildWorld();world.parts=Array.from({length:1500},(_,i)=>({id:'p'+i,name:'Brick',shape:1,s:[4,2,4],p:[(i%50)*6,1,Math.floor(i/50)*6],q:[0,0,0,1],color:'#ff0000',surface:'studs'}));
  const physics=new Physics(R,buildWorldToMap(world)),meshes=new Map(world.parts.map(p=>[p.id,{userData:{partId:p.id},raycast(){assert.fail('must not scan render triangles');}}]));
  try{
    const ray=new T.Ray(new T.Vector3(60,30,60),new T.Vector3(0,-1,0)),hit=pickBuildWorld(physics,ray,meshes,null);
    assert.equal(hit.object.userData.partId,'p510');assert.ok(Math.abs(hit.point.y-2)<.001);assert.ok(hit.normal.y>.99);
    assert.equal(pickBuildWorld(physics,ray,meshes,null,'p510'),null);
    world.parts[510].p[1]=10;physics.replaceMap(buildWorldToMap(world));physics.step();
    assert.ok(Math.abs(pickBuildWorld(physics,ray,meshes,null).point.y-11)<.001);
    world.parts.splice(510,1);physics.replaceMap(buildWorldToMap(world));physics.step();
    assert.equal(pickBuildWorld(physics,ray,meshes,null),null);
  }finally{physics.dispose();}
});

test('terrain picking follows the heightfield and returns world-space slope normals',()=>{
  const terrain={origin:[0,0],cell:4,columns:1,rows:1,heights:new Float32Array([0,4,0,4]),materials:['grass'],waterLevel:-5,bottom:-8,heightfield:true};
  const physics=new Physics(R,{spawns:[[0,20,0]],parts:[],terrain}),object=new T.Group();
  try{
    const hit=pickBuildWorld(physics,new T.Ray(new T.Vector3(2,10,2),new T.Vector3(0,-1,0)),new Map(),object,'dragged');
    assert.equal(hit.object,object);assert.ok(Math.abs(hit.point.y-2)<.001);assert.ok(hit.normal.y>.7&&hit.normal.y<.71);
  }finally{physics.dispose();}
});

test('pointer events are coalesced per frame, final movement is flushed on release, and cancellation drops it',()=>{
  const positions=[],update=latestPointerUpdate(e=>positions.push(e.clientX));
  for(let i=0;i<100;i++)update.push({clientX:i});assert.deepEqual(positions,[]);
  update.flush();assert.deepEqual(positions,[99]);update.flush();assert.deepEqual(positions,[99]);
  update.push({clientX:125});update.flush();assert.deepEqual(positions,[99,125]);
  update.push({clientX:150});update.cancel();update.flush();assert.deepEqual(positions,[99,125]);
});

test('terrain grid picking covers exact boundaries and oblique rays without scanning the rendered mesh',()=>{
  const terrain={origin:[-1500,-1500],cell:4,columns:750,rows:750,heights:new Float32Array(751*751).fill(8)};
  for(const [x,z] of [[160,180],[-1500,-1500],[1500,1500],[0,0]]){
    const ray=new T.Ray(new T.Vector3(x,150,z),new T.Vector3(0,-1,0));
    const hit=pickTerrainGrid(terrain,ray);assert.ok(hit);assert.equal(hit.point.y,8);
    const picked=pickBuildWorld({map:{terrain},ray:()=>null},ray,new Map(),new T.Group());assert.equal(picked.point.y,8);
  }
  const ray=new T.Ray(new T.Vector3(-1700,108,0),new T.Vector3(3,-1,0).normalize());
  const hit=pickTerrainGrid(terrain,ray);assert.ok(Math.abs(hit.point.x+1400)<.001);assert.equal(pickTerrainGrid(terrain,ray,100),null);
  assert.equal(pickTerrainGrid(terrain,new T.Ray(new T.Vector3(160,0,180),new T.Vector3(0,1,0))),null,'back faces stay unpickable');
});
