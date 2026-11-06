import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as T from 'three';
import R from '@dimforge/rapier3d-compat';
import {alignProjectile,advanceProjectile,configurePhysicsWorld} from '../epikblox-blank/public/physics-quality.js';
import {patchGamePhysics} from '../src/game-physics.js';
await R.init();
const item=(velocity,kind='rocket')=>({p:new T.Vector3(),v:velocity,mesh:new T.Object3D(),age:0,kind});

test('rocket heading follows its velocity without sideways bank for every yaw and pitch',()=>{
 for(let yaw=-Math.PI;yaw<=Math.PI;yaw+=.2)for(let pitch=-1.5;pitch<=1.5;pitch+=.15){
  const v=new T.Vector3(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch));
  const mesh=new T.Object3D();alignProjectile(mesh,v);
  assert.ok(new T.Vector3(0,0,1).applyQuaternion(mesh.quaternion).distanceTo(v)<1e-6);
  const right=new T.Vector3(1,0,0).applyQuaternion(mesh.quaternion);assert.ok(Math.abs(right.y)<1e-6);
 }
 for(const v of [new T.Vector3(0,1,0),new T.Vector3(0,-1,0),new T.Vector3()]){
  const mesh=new T.Object3D();alignProjectile(mesh,v);assert.ok(mesh.quaternion.toArray().every(Number.isFinite));
 }
});

test('projectile integration is consistent at 30, 60 and 144Hz and stops stale extrapolation',()=>{
 const ends=[];
 for(const hz of [30,60,144]){
  const p=item(new T.Vector3(40,30,0),'pellet');
  for(let elapsed=0;elapsed<.2-1e-8;){const dt=Math.min(1/hz,.2-elapsed);p.age+=dt;advanceProjectile(p,dt,{ray:()=>null});elapsed+=dt;}
  ends.push(p.p.clone());
 }
 for(const p of ends)assert.ok(p.distanceTo(new T.Vector3(8,6-196.2*.2*.2/2,0))<1e-6);
 const rocket=item(new T.Vector3(120,0,0));
 for(let i=0;i<120;i++){rocket.age+=1/60;advanceProjectile(rocket,1/60,{ray:()=>null});}
 assert.ok(Math.abs(rocket.p.x-30)<1e-6);
});

test('a fast rocket cannot visually cross a thin wall between server snapshots',()=>{
 const world=new R.World({x:0,y:-196.2,z:0});configurePhysicsWorld(world);world.timestep=1/120;
 world.createCollider(R.ColliderDesc.cuboid(.05,8,8).setTranslation(8,0,0));world.step();
 const p=item(new T.Vector3(180,0,0));p.age=.1;
 const physics={ray:(o,d,len)=>world.castRayAndGetNormal(new R.Ray(o,d),len,true)};
 advanceProjectile(p,.1,physics);assert.ok(p.p.x>7.8&&p.p.x<7.95);
 p.age+=.1;advanceProjectile(p,.1,physics);assert.ok(p.p.x<7.95);
 world.free();
});

test('Rapier keeps its fixed clock and resolves CCD against thin geometry',()=>{
 const world=new R.World({x:0,y:0,z:0});world.timestep=1/120;configurePhysicsWorld(world);
 assert.equal(world.timestep,Math.fround(1/120));assert.equal(world.integrationParameters.numSolverIterations,6);assert.equal(world.integrationParameters.maxCcdSubsteps,4);
 world.createCollider(R.ColliderDesc.cuboid(.025,10,10).setTranslation(2,0,0));
 const body=world.createRigidBody(R.RigidBodyDesc.dynamic().setCcdEnabled(true).setLinvel(1000,0,0));
 world.createCollider(R.ColliderDesc.ball(.1).setRestitution(0),body);
 for(let i=0;i<20;i++)world.step();
 assert.ok(body.translation().x<2);assert.ok(Number.isFinite(body.translation().x));world.free();
});

test('deployed bundle adapter is bounded, idempotent, and rejects unknown signatures',async()=>{
 const source=await fs.readFile(new URL('../qa/base/game.js',import.meta.url),'utf8');
 const out=patchGamePhysics(source);assert.equal(out.patched,true);assert.equal(patchGamePhysics(out.source).source,out.source);
 assert.equal((out.source.match(/__epikPhysics71\(this.world\)/g)||[]).length,1);
 assert.throws(()=>patchGamePhysics(source.replace('106.2:196.2','107.2:196.2')),/signature/);
 const esbuild=await import('esbuild');await esbuild.transform(out.source,{loader:'js'});
});
