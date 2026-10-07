import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import R from '@dimforge/rapier3d-compat';
import {createSwimmingMotion} from '../epikblox-blank/public/swimming-motion.js';
await R.init();
async function rig(){
 const b=await readFile(new URL('../src/Avatar-2008.glb',import.meta.url));
 const {scene:model}=await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'');
 const swim=createSwimmingMotion(R,model),bone=name=>model.getObjectByName(name);
 const tick=(n,swimming=true,speed=0,equipped=false)=>{for(let i=0;i<n;i++){swim.beforeAnimation();swim.update(1/60,swimming,speed,equipped);}};
 return {model,swim,bone,tick};
}
test('idle treading, moving strokes and kicking are visible on the real six-part rig',async()=>{
 const f=await rig();try{
  f.tick(120);const tread=f.bone('TorsoJoint').quaternion.angleTo(new T.Quaternion());
  assert(tread<.2);assert(f.bone('LeftShoulder').quaternion.angleTo(new T.Quaternion())>.8);
  const arm=f.bone('LeftShoulder').quaternion.clone();f.tick(15);assert(arm.angleTo(f.bone('LeftShoulder').quaternion)>.08);
  f.tick(120,true,11);assert(f.bone('TorsoJoint').quaternion.angleTo(new T.Quaternion())>1);
  const hip=f.bone('LeftHip').quaternion.clone(),stroke=f.bone('LeftShoulder').quaternion.clone();f.tick(15,true,11);
  assert(hip.angleTo(f.bone('LeftHip').quaternion)>.1);assert(stroke.angleTo(f.bone('LeftShoulder').quaternion)>.2);
  assert.deepEqual(f.model.scale.toArray(),[1,1,1]);
 }finally{f.swim.dispose();}
});
test('entering eases in, leaving restores the animation pose, and holding a tool preserves its arm',async()=>{
 const f=await rig(),original=new Map();f.model.traverse(b=>{if(b.isBone)original.set(b,[b.position.clone(),b.quaternion.clone()]);});
 try{
  f.tick(1);assert(f.bone('LeftShoulder').quaternion.angleTo(new T.Quaternion())<.15);
  f.tick(120,true,11);f.tick(180,false,0);f.swim.beforeAnimation();
  for(const [b,[p,q]] of original){assert(b.position.equals(p),b.name);assert(b.quaternion.angleTo(q)<1e-7,b.name);}
  const right=f.bone('RightShoulder');right.quaternion.setFromAxisAngle(new T.Vector3(1,0,0),1.2);const hold=right.quaternion.clone();
  f.tick(120,true,11,true);assert(right.quaternion.angleTo(hold)<1e-7);assert(f.bone('LeftShoulder').quaternion.angleTo(new T.Quaternion())>1);
 }finally{f.swim.dispose();}
});
