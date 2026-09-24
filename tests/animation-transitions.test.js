import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createAnimationTransitions,ANIMATION_BLEND} from '../epikblox-blank/public/animation-transitions.js';

async function fixture(){
  const b=await readFile(new URL('../src/Avatar-2008.glb',import.meta.url));
  const {scene:model,animations}=await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'');
  const mixer=new T.AnimationMixer(model),actions={},transitions=createAnimationTransitions();
  for(const clip of animations){
    const variants=clip.name.startsWith('Tool')?[[clip.name,clip.tracks.filter(t=>t.name.includes('RightShoulder'))]]:[[clip.name,clip.tracks],[clip.name+'Armed',clip.tracks.filter(t=>!t.name.includes('RightShoulder'))]];
    for(const [name,tracks] of variants){const a=mixer.clipAction(new T.AnimationClip(name,clip.duration,tracks));a.setLoop(['Idle','Walk','ToolHold'].includes(clip.name)?T.LoopRepeat:T.LoopOnce,Infinity);a.clampWhenFinished=true;actions[name]=a;}
  }
  return {model,mixer,actions,transitions,tick(dt){transitions.update(dt);mixer.update(dt);}};
}

test('equipping visibly raises the real shoulder over 450 ms without interrupting the legs',async()=>{
  const f=await fixture(),{actions:a,transitions:t}=f;
  t.transition('body',a.Idle);f.tick(.01);
  const shoulder=f.model.getObjectByName('RightShoulder'),start=shoulder.quaternion.clone();
  const target=new T.Quaternion().fromArray(a.ToolHold.getClip().tracks[0].values);
  t.transition('body',a.IdleArmed,ANIMATION_BLEND.equip);t.transition('tool',a.ToolHold,ANIMATION_BLEND.equip);
  f.tick(.1);assert(shoulder.quaternion.angleTo(start)>.01);assert(shoulder.quaternion.angleTo(target)>.5);
  const first=shoulder.quaternion.angleTo(target);f.tick(.125);assert(shoulder.quaternion.angleTo(target)<first);assert(shoulder.quaternion.angleTo(target)>.2);
  f.tick(.225);assert(shoulder.quaternion.angleTo(target)<.001);assert(!a.Idle.isRunning());
  assert.equal(a.IdleArmed.getEffectiveWeight(),1);assert.equal(a.ToolHold.getEffectiveWeight(),1);
});

test('jump blends in gradually and rapid state changes do not snap the pose',async()=>{
  const f=await fixture(),{actions:a,transitions:t}=f;
  t.transition('body',a.Idle);f.tick(.01);const shoulder=f.model.getObjectByName('LeftShoulder'),before=shoulder.quaternion.clone();
  t.transition('body',a.Jump);f.tick(.016);assert(shoulder.quaternion.angleTo(before)<.08);
  assert(a.Jump.getEffectiveWeight()>0&&a.Jump.getEffectiveWeight()<.02);f.tick(.1);
  const midway=shoulder.quaternion.clone();t.transition('body',a.Fall);f.tick(0);assert(shoulder.quaternion.angleTo(midway)<.001);
  f.tick(.4);assert.equal(a.Fall.getEffectiveWeight(),1);assert(!a.Idle.isRunning());assert(!a.Jump.isRunning());
});

test('walk phase survives equipping, reversing a fade is continuous, and stop clears all actions',async()=>{
  const f=await fixture(),{actions:a,transitions:t}=f;
  t.transition('body',a.Walk);f.tick(.2);const phase=a.Walk.time;
  t.transition('body',a.WalkArmed,.45);t.transition('tool',a.ToolHold,.45);assert.equal(a.WalkArmed.time,phase);
  f.tick(.15);const weight=a.Walk.getEffectiveWeight();t.transition('body',a.Walk,.45);t.transition('tool',null,.45);f.tick(0);assert.equal(a.Walk.getEffectiveWeight(),weight);
  f.tick(.45);assert.equal(a.Walk.getEffectiveWeight(),1);assert(!a.ToolHold.isRunning());assert(!a.WalkArmed.isRunning());
  t.stop();assert(Object.values(a).every(x=>!x.isRunning()));t.transition('body',a.Idle);f.tick(.01);assert.equal(a.Idle.getEffectiveWeight(),1);
});

test('a finished sword swing eases back to holding without leaving the shoulder stuck',async()=>{
  const f=await fixture(),{actions:a,transitions:t}=f;
  t.transition('body',a.IdleArmed);t.transition('tool',a.ToolHold,.45);f.tick(.5);
  f.mixer.addEventListener('finished',event=>{if(event.action===a.ToolSlash)t.transition('tool',a.ToolHold,ANIMATION_BLEND.returnToHold);});
  t.transition('tool',a.ToolSlash,ANIMATION_BLEND.attack);
  for(let i=0;i<50;i++)f.tick(.016);
  assert.equal(a.ToolHold.getEffectiveWeight(),1);assert(!a.ToolSlash.isRunning());
  assert(f.model.getObjectByName('RightShoulder').quaternion.angleTo(new T.Quaternion().fromArray(a.ToolHold.getClip().tracks[0].values))<.001);
});
