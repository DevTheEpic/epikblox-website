import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createRadioHolder,createRadioAudio} from '../epikblox-blank/public/radio-tools.js';

globalThis.self=globalThis;
globalThis.createImageBitmap=async blob=>{const b=Buffer.from(await blob.arrayBuffer());return {width:b.readUInt32BE(16),height:b.readUInt32BE(20),close(){}};};
async function glb(path){const b=await readFile(new URL(path,import.meta.url));return new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'');}
async function avatar(){
 const asset=await glb('../src/Avatar-2008.glb'),model=asset.scene;
 model.updateMatrixWorld(true);let box=new T.Box3().setFromObject(model);model.scale.multiplyScalar(6/box.getSize(new T.Vector3()).y);box.setFromObject(model);const center=box.getCenter(new T.Vector3());model.position.sub(new T.Vector3(center.x,box.min.y,center.z));
 const mixer=new T.AnimationMixer(model),hold=asset.animations.find(c=>c.name==='ToolHold'),action=mixer.clipAction(new T.AnimationClip('ToolHold',hold.duration,hold.tracks.filter(t=>t.name.includes('RightShoulder'))));action.play();mixer.update(.2);model.updateMatrixWorld(true);model.traverse(o=>o.skeleton?.update());
 return {model,actions:{ToolHold:action},mixer};
}
test('the uploaded radio loads with its speakers, handle and both embedded textures',async()=>{
 const {scene}=await glb('../epikblox-blank/public/assets/boombox/music-radio.glb');
 for(const name of ['HandleJuke','Speaker1Juke','Speaker2Juke'])assert(scene.getObjectByName(name),name);
 const images=new Set();scene.traverse(o=>{if(!o.isMesh)return;assert(Array.from(o.geometry.attributes.position.array).every(Number.isFinite));assert(Array.from(o.geometry.attributes.normal.array).every(Number.isFinite));for(const m of [].concat(o.material)){assert(m.map?.image?.width>0);images.add(m.map.image);}});
 assert.equal(images.size,2);const bounds=new T.Box3().setFromObject(scene);assert(Math.abs(bounds.getSize(new T.Vector3()).x-1)<.0001);
 const bar=new T.Box3().setFromObject(scene.getObjectByName('HandleJuke'));assert(bar.containsPoint(new T.Vector3()),'the pivot sits in the handle bar');
});
test('the radio sits above and centered on the arm while the GLB hold animation owns the arm',async()=>{
 const actor=await avatar(),{scene}=await glb('../epikblox-blank/public/assets/boombox/music-radio.glb'),bone=actor.model.getObjectByName('RightShoulder'),before=bone.quaternion.clone();
 const holder=createRadioHolder(actor,scene);actor.model.updateMatrixWorld(true);
 assert(bone.quaternion.equals(before),'attaching the radio must not pose the bone');
 const arm=new T.Box3().setFromObject(actor.model.getObjectByName('Right_Arm'),true),radio=new T.Box3().setFromObject(holder);
 assert(radio.min.y>=arm.max.y-.01&&radio.min.y<arm.max.y+.08,'radio rests on top of the arm');
 assert(Math.abs(radio.getCenter(new T.Vector3()).x-arm.getCenter(new T.Vector3()).x)<.03,'centered across the arm');
 assert(radio.min.z>=arm.min.z-.05&&radio.max.z<=arm.max.z+.05,'body stays within the arm length');
 assert(new T.Vector3(0,0,-1).transformDirection(holder.matrixWorld).x<-.999,'speakers face away from the right side of the torso');assert(new T.Vector3(0,1,0).transformDirection(holder.matrixWorld).y>.999,'radio stays upright');
 for(const dt of [.1,.5,1.2]){actor.mixer.update(dt);actor.model.updateMatrixWorld(true);assert(bone.quaternion.angleTo(before)<.0001);}
 holder.removeFromParent();assert(bone.quaternion.angleTo(before)<.0001);
});
test('a playing radio that is put away hangs on the back of the torso with its speakers facing backward',async()=>{
 const actor=await avatar(),{scene}=await glb('../epikblox-blank/public/assets/boombox/music-radio.glb'),joint=actor.model.getObjectByName('TorsoJoint');
 const holder=createRadioHolder(actor,scene,'back');actor.model.updateMatrixWorld(true);
 assert.equal(holder.parent,joint,'the radio is attached to the torso joint');
 assert(holder.userData.gameTool,'the radio is marked as a game tool');
 const torso=new T.Box3().setFromObject(actor.model.getObjectByName('Torso'),true),radio=new T.Box3().setFromObject(holder);
 assert(radio.max.z<=torso.min.z+.03,'the radio stays behind the torso');
 assert(radio.min.z<torso.min.z-.2,'the radio has depth behind the torso');
 assert(Math.abs(radio.getCenter(new T.Vector3()).x-torso.getCenter(new T.Vector3()).x)<.03,'centered across the back');
 assert(radio.min.y>=torso.min.y&&radio.max.y<=torso.max.y,'the radio stays within the torso height');
 assert(radio.getSize(new T.Vector3()).x<=torso.getSize(new T.Vector3()).x,'the radio is not wider than the torso');
 assert(new T.Vector3(0,0,-1).transformDirection(holder.matrixWorld).z<-.999,'speakers face away from the back');
 assert(new T.Vector3(0,1,0).transformDirection(holder.matrixWorld).y>.999,'radio stays upright');
 holder.removeFromParent();assert.equal(joint.children.includes(holder),false);
});
test('radio audio runs through the game listener, uses distance attenuation and releases its nodes',()=>{
 const made=[],param=()=>({value:0,setTargetAtTime(v){this.value=v;},linearRampToValueAtTime(v){this.value=v;}});
 const node=extra=>{const n={outputs:new Set(),connect(to){this.outputs.add(to);},disconnect(to){if(to)this.outputs.delete(to);else this.outputs.clear();},...extra};made.push(n);return n;};
 const context={currentTime:0,createGain:()=>node({gain:param()}),createPanner:()=>node(Object.fromEntries(['positionX','positionY','positionZ','orientationX','orientationY','orientationZ'].map(k=>[k,param()]))),createMediaElementSource:element=>node({element})};
 const input={},listener={context,timeDelta:0,getInput:()=>input},element={},source=createRadioAudio(listener,element,.6);
 assert.equal(source.source.element,element);assert(source.gain.outputs.has(input));assert(source.source.outputs.has(source.panner));
 assert.equal(source.getDistanceModel(),'linear');assert.equal(source.getRefDistance(),15);assert.equal(source.getMaxDistance(),110);assert.equal(source.getRolloffFactor(),1);
 const gainAt=distance=>Math.max(0,1-source.getRolloffFactor()*(Math.max(distance,source.getRefDistance())-source.getRefDistance())/(source.getMaxDistance()-source.getRefDistance()));
 assert.equal(gainAt(5),1);assert(gainAt(50)<gainAt(20));assert.equal(gainAt(110),0);assert.equal(gainAt(200),0);
 source.position.set(-4,3,22);source.updateMatrixWorld(true);assert.equal(source.panner.positionX.value,-4);assert.equal(source.panner.positionZ.value,22);
 source.disconnect();source.gain.disconnect();assert(made.every(n=>n.outputs.size===0));
});
