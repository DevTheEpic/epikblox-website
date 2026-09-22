import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createDancePlayback} from '../epikblox-blank/public/dance-playback.js';
import {DANCES} from '../multiplayer-server/emotes.js';
const data=JSON.parse(await readFile(new URL('../epikblox-blank/public/assets/animations/r6-dances.json',import.meta.url)));
async function fixture(){
 const b=await readFile(new URL('../src/Avatar-2008.glb',import.meta.url));const gltf=await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'');
 const model=gltf.scene,mixer=new T.AnimationMixer(model),actions={};
 for(const c of [...gltf.animations,...data.clips.map(c=>T.AnimationClip.parse(c))]){actions[c.name]=mixer.clipAction(c);actions[c.name].setLoop(T.LoopRepeat,Infinity);}
 let now=1000;const actor={actions,state:'Idle',dead:false,action:null,setState(state){this.state=state;const next=actions[this.dance.state(state)];if(next===this.action)return;this.action?.stop();this.action=next;next.reset().play();this.dance.start(next);}};
 actor.dance=createDancePlayback(actor,()=>now);actor.setState('Idle');return {actor,mixer,model,time:t=>now=t};
}
test('original dance tracks bind to the avatar and move every limb with finite normalized poses',async()=>{
 assert.deepEqual(data.sources.map(s=>s.id),DANCES);
 const f=await fixture();
 for(const clip of data.clips){
  assert.equal(clip.tracks.length,12);const c=f.actor.actions[clip.name].getClip();assert(c.validate());
  for(const track of c.tracks){assert(f.model.getObjectByName(track.name.split('.')[0]));assert(Array.from(track.values).every(Number.isFinite));}
  f.actor.dance.sync({clip:Number(clip.name.slice(5)),n:DANCES.indexOf(Number(clip.name.slice(5)))+1,age:.15});f.mixer.update(.05);f.model.updateMatrixWorld(true);
  f.model.traverse(o=>{if(!o.isBone)return;assert(o.position.length()<7);assert(Math.abs(o.quaternion.length()-1)<.001);});
 }
});
test('repeated snapshots do not restart dances; local movement rejects delayed snapshots',async()=>{
 const f=await fixture(),info={clip:DANCES[0],n:1,age:.5};f.actor.dance.sync(info);assert.equal(f.actor.action.time,.5);
 f.mixer.update(.1);const time=f.actor.action.time;f.actor.dance.sync({...info,age:.6});assert.equal(f.actor.action.time,time);
 f.actor.dance.cancel();assert.equal(f.actor.action.getClip().name,'Idle');f.actor.dance.sync(info);assert.equal(f.actor.action.getClip().name,'Idle');
 f.actor.dance.sync({...info,n:2});assert.equal(f.actor.action.getClip().name,'Dance'+DANCES[0]);
 f.actor.setState('Walk');assert.equal(f.actor.action.getClip().name,'Walk');f.actor.dance.sync(null);f.actor.setState('Idle');assert.equal(f.actor.action.getClip().name,'Idle');
 f.actor.dance.clear();f.actor.dance.sync(info);assert.equal(f.actor.action.getClip().name,'Dance'+DANCES[0],'a new server session can restart serial numbering');
 f.actor.dance.sync({...info,n:3});f.actor.dead=true;f.actor.dance.sync({...info,n:4});assert.equal(f.actor.dance.state('Idle'),'Idle');
});
