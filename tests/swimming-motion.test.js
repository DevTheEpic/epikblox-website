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
  f.tick(120,true,11);const lean=f.bone('TorsoJoint').quaternion.angleTo(new T.Quaternion());assert(lean>.4&&lean<.6);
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

test('real animation mixer can enter, accelerate and leave water without flips, drift or a stuck tool arm',async()=>{
 const b=await readFile(new URL('../src/Avatar-2008.glb',import.meta.url));
 const {scene:model,animations}=await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'');
 const {createAnimationTransitions}=await import('../epikblox-blank/public/animation-transitions.js');
 const mixer=new T.AnimationMixer(model),transitions=createAnimationTransitions(),swim=createSwimmingMotion(R,model);
 const idle=mixer.clipAction(animations.find(c=>c.name==='Idle')),walk=mixer.clipAction(animations.find(c=>c.name==='Walk'));
 const bones=['LeftShoulder','RightShoulder','LeftHip','RightHip','TorsoJoint','Neck'].map(n=>model.getObjectByName(n));
 const positions=bones.map(b=>b.position.clone());let previous;
 transitions.transition('body',walk);
 try{
  for(let frame=0;frame<600;frame++){
   const water=frame>=60&&frame<420,speed=frame<160?0:frame<240?11:frame<290?0:11;
   if(frame===60)transitions.transition('body',idle);
   if(frame===420)transitions.transition('body',walk);
   swim.beforeAnimation();transitions.update(1/60);mixer.update(1/60);swim.update(1/60,water,speed);
   for(const [i,bone] of bones.entries()){
    assert(bone.position.distanceTo(positions[i])<1e-6,'Swim must not move joint anchors');
    assert(Math.abs(bone.quaternion.length()-1)<1e-6);
    if(previous)assert(bone.quaternion.angleTo(previous[i])<.25,bone.name+' flipped at '+frame);
   }
   previous=bones.map(b=>b.quaternion.clone());
  }
  swim.beforeAnimation();const recovered=bones.map(b=>b.quaternion.clone());mixer.update(0);
  bones.forEach((bone,i)=>assert(bone.quaternion.toArray().every((value,j)=>Math.abs(value-recovered[i].toArray()[j])<1e-6),'Final pose differs from the mixer'));
 }finally{swim.dispose();transitions.stop();mixer.stopAllAction();}
});
