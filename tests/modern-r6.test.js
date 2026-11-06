import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MOTION91} from '../scripts/animations91.mjs';
import {MOVEMENT_CLIPS,parseGLB} from '../scripts/modern-r6-movement.mjs';
import {createAnimationTransitions,ANIMATION_BLEND} from '../reference/animations67/animation-transitions.js';
const before=await fs.readFile(new URL('../reference/animations67/Avatar-before.glb',import.meta.url));
const after=await fs.readFile(new URL('../dist/src/Avatar-2008.glb',import.meta.url));
import {importSequences} from '../scripts/import-original-r6.mjs';
const sequences=JSON.parse(await fs.readFile(new URL('../reference/animations70/keyframes.json',import.meta.url)));
const movementAsset=await fs.readFile(new URL('../reference/bodies88/r6.glb',import.meta.url));
const original=parseGLB(before),updated=parseGLB(movementAsset);
const load=bytes=>new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');

test('original source keyframes replace only movement; rig, geometry, sitting and tools stay intact',()=>{
 const generated=importSequences(before,sequences);assert.deepEqual(generated,movementAsset);
 assert.deepEqual(updated.binary.subarray(0,original.binary.length),original.binary);
 for(const key of ['nodes','meshes','skins','materials','textures','images'])assert.deepEqual(updated.json[key],original.json[key],key);
 for(const clip of original.json.animations.filter(a=>!MOVEMENT_CLIPS.includes(a.name)))assert.deepEqual(updated.json.animations.find(a=>a.name===clip.name),clip);
 for(const accessor of original.json.accessors.entries())assert.deepEqual(updated.json.accessors[accessor[0]],accessor[1]);
});

test('new movement preserves original tools, sitting and every bone',async()=>{
 const previous=await load(movementAsset),next=await load(after);
 assert.deepEqual(next.animations.filter(c=>!MOTION91.includes(c.name)).map(c=>({name:c.name,duration:c.duration,tracks:c.tracks.map(t=>({name:t.name,times:Array.from(t.times),values:Array.from(t.values)}))})),previous.animations.filter(c=>!MOTION91.includes(c.name)).map(c=>({name:c.name,duration:c.duration,tracks:c.tracks.map(t=>({name:t.name,times:Array.from(t.times),values:Array.from(t.values)}))})));
 const bones=g=>{const out=[];g.scene.traverse(b=>{if(b.isBone)out.push([b.name,b.parent?.name,b.position.toArray(),b.quaternion.toArray(),b.scale.toArray()]);});return out;};assert.deepEqual(bones(next),bones(previous));
});

test('actual R6 asset keyframes preserve durations and use finite normalized joint rotations',async()=>{
 const {animations,scene}=await load(movementAsset);assert.equal(scene.getObjectByName('RightElbow'),undefined);
 const names={Idle:'idle',Walk:'run',Climb:'climb',Jump:'jump',Fall:'fall'};
 for(const [name,key] of Object.entries(names)){
  const clip=animations.find(c=>c.name===name),frames=sequences[key].frames;
  assert.ok(Math.abs(clip.duration-frames.at(-1).time)<1e-6);
  assert.equal(clip.tracks.length,12);
  for(const track of clip.tracks){const part={TorsoJoint:'Torso',Neck:'Head',RightShoulder:'Right Arm',LeftShoulder:'Left Arm',RightHip:'Right Leg',LeftHip:'Left Leg'}[track.name.split('.')[0]];const keys=frames.filter(f=>f.poses[part]&&(f.poses[part].Weight??1)>0);assert.equal(track.times.length,keys.length+(keys.at(-1).time<frames.at(-1).time?1:0));assert.ok([...track.values].every(Number.isFinite));
   if(track.name.endsWith('.quaternion'))for(let i=0;i<track.times.length;i++)assert.ok(Math.abs(new T.Quaternion().fromArray(track.values,i*4).length()-1)<1e-6);
  }
 }
 const run=animations.find(c=>c.name==='Walk');assert.ok(Math.abs(run.duration-2/3)<1e-5);
});

function poseTool(gltf,bodyName,toolName,time){
 const mixer=new T.AnimationMixer(gltf.scene),body=gltf.animations.find(c=>c.name===bodyName),tool=gltf.animations.find(c=>c.name===toolName);
 mixer.clipAction(new T.AnimationClip(body.name+'Armed',body.duration,body.tracks.filter(t=>!t.name.includes('RightShoulder')))).play();
 mixer.clipAction(new T.AnimationClip(tool.name,tool.duration,tool.tracks.filter(t=>t.name.includes('RightShoulder')))).play();
 mixer.update(time);gltf.scene.updateMatrixWorld(true);
 const shoulder=gltf.scene.getObjectByName('RightShoulder').matrix.clone();mixer.stopAllAction();return shoulder;
}

test('holding, slashing and lunging keep the exact local tool shoulder pose with every new movement clip',async()=>{
 const old=await load(before),next=await load(after);
 for(const body of MOVEMENT_CLIPS)for(const tool of ['ToolHold','ToolSlash','ToolLunge'])for(const time of [.05,.15,.25]){
  const a=poseTool(old,body,tool,time),b=poseTool(next,body,tool,time);
  for(let i=0;i<16;i++)assert.ok(Math.abs(a.elements[i]-b.elements[i])<1e-7,body+'/'+tool);
 }
 const oldSit=old.animations.find(c=>c.name==='Sit'),newSit=next.animations.find(c=>c.name==='Sit');assert.deepEqual(T.AnimationClip.toJSON(newSit),{...T.AnimationClip.toJSON(oldSit),uuid:newSit.uuid});
});

test('equipping preserves run phase and the original 450ms shoulder blend',async()=>{
 const {scene,animations}=await load(after),mixer=new T.AnimationMixer(scene),transitions=createAnimationTransitions();
 const run=animations.find(c=>c.name==='Walk'),hold=animations.find(c=>c.name==='ToolHold');
 const unarmed=mixer.clipAction(run),armed=mixer.clipAction(new T.AnimationClip('WalkArmed',run.duration,run.tracks.filter(t=>!t.name.includes('RightShoulder')))),tool=mixer.clipAction(new T.AnimationClip('ToolHold',hold.duration,hold.tracks.filter(t=>t.name.includes('RightShoulder'))));
 const tick=dt=>{transitions.update(dt);mixer.update(dt);};transitions.transition('body',unarmed);tick(.23);
 const phase=unarmed.time;transitions.transition('body',armed,ANIMATION_BLEND.equip);transitions.transition('tool',tool,ANIMATION_BLEND.equip);assert.equal(armed.time,phase);
 tick(.225);assert.ok(Math.abs(tool.getEffectiveWeight()-.5)<1e-8);tick(.225);assert.equal(tool.getEffectiveWeight(),1);assert.equal(armed.getEffectiveWeight(),1);assert.equal(unarmed.isRunning(),false);
});
