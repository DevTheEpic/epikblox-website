import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

const realFetch=globalThis.fetch;
globalThis.self=globalThis;
globalThis.addEventListener=()=>{};
globalThis.removeEventListener=()=>{};
globalThis.createImageBitmap=async blob=>{const b=Buffer.from(await blob.arrayBuffer());return {width:b.readUInt32BE(16),height:b.readUInt32BE(20),close(){}};};
globalThis.Request=class{constructor(url){this.url=String(url);}};
globalThis.ProgressEvent=class{constructor(type,init={}){this.type=type;Object.assign(this,init);}};
globalThis.fetch=async request=>{
  const url=typeof request==='string'?request:request.url;
  if(url.startsWith('blob:'))return realFetch(url);
  return new Response(await readFile(new URL('../epikblox-blank/public'+url.split('?')[0],import.meta.url)));
};
globalThis.Audio=class{
  constructor(){this.loop=false;this.duration=NaN;this.currentTime=0;}
  addEventListener(){}
  play(){return Promise.resolve();}
  pause(){}
  load(){}
  removeAttribute(){}
};

const {createBoombox,BOOMBOX_SLOT}=await import('../epikblox-blank/public/boombox.js');

const node=()=>({connect(){},disconnect(){}});
const listener={
  context:{currentTime:0,createGain:()=>({...node(),gain:{value:1,setTargetAtTime(){},setValueAtTime(){}}}),createPanner:node,createMediaElementSource:node},
  getInput:()=>node()
};

async function avatar() {
  const bytes=await readFile(new URL('../src/Avatar-2008.glb',import.meta.url));
  const asset=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
  const model=asset.scene;
  const hold=asset.animations.find(clip=>clip.name==='ToolHold');
  const mixer=new T.AnimationMixer(model);
  const action=mixer.clipAction(new T.AnimationClip('ToolHold',hold.duration,hold.tracks.filter(track=>track.name.includes('RightShoulder'))));
  action.play();mixer.update(.2);model.updateMatrixWorld(true);
  return {model,actions:{ToolHold:action}};
}

const song={song:'jersey-nova',n:1,loop:true,age:0};
const settle=()=>new Promise(resolve=>setTimeout(resolve,150));
const radio=actor=>actor.model.getObjectByName('Boombox');
const hasSpeaker=holder=>holder.children.some(child=>child instanceof T.PositionalAudio);

test('a playing boombox moves from the hand to the back when it is put away and keeps its sound',async()=>{
  const boombox=createBoombox({listener,sendTool(){},local:null,enabled:false});
  const actor=await avatar();

  boombox.sync(actor,{equipped:BOOMBOX_SLOT,dead:false,boombox:song});
  await settle();
  assert.equal(radio(actor).parent.name,'RightShoulder');
  assert.equal(hasSpeaker(radio(actor)),true);

  boombox.sync(actor,{equipped:0,dead:false,boombox:song});
  assert.equal(actor.model.getObjectsByProperty('name','Boombox').length,1);
  assert.equal(radio(actor).parent.name,'TorsoJoint');
  assert.equal(hasSpeaker(radio(actor)),true);

  boombox.sync(actor,{equipped:2,dead:false,boombox:song});
  assert.equal(radio(actor).parent.name,'TorsoJoint');

  boombox.sync(actor,{equipped:BOOMBOX_SLOT,dead:false,boombox:song});
  assert.equal(radio(actor).parent.name,'RightShoulder');
  assert.equal(hasSpeaker(radio(actor)),true);

  boombox.destroy();
});

test('the boombox disappears when the music stops while it is put away or the player is dead',async()=>{
  const boombox=createBoombox({listener,sendTool(){},local:null,enabled:false});
  const actor=await avatar();

  boombox.sync(actor,{equipped:BOOMBOX_SLOT,dead:false,boombox:song});
  await settle();
  boombox.sync(actor,{equipped:0,dead:false,boombox:song});
  assert.ok(radio(actor));

  boombox.sync(actor,{equipped:0,dead:false});
  assert.equal(radio(actor),undefined);

  boombox.sync(actor,{equipped:0,dead:false,boombox:song});
  await settle();
  assert.equal(radio(actor).parent.name,'TorsoJoint');
  boombox.sync(actor,{equipped:0,dead:true,boombox:song});
  assert.equal(radio(actor),undefined);

  boombox.destroy();
});

test('a boombox that is put away without music is not shown',async()=>{
  const boombox=createBoombox({listener,sendTool(){},local:null,enabled:false});
  const actor=await avatar();
  boombox.sync(actor,{equipped:0,dead:false});
  await settle();
  assert.equal(radio(actor),undefined);
  boombox.destroy();
});
