import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createColaHolder,poseCola} from '../epikblox-blank/public/epikcola-grip.js';
import {SONGS} from '../epikblox-blank/public/boombox.js';

globalThis.self=globalThis;
globalThis.createImageBitmap=async blob=>{const b=Buffer.from(await blob.arrayBuffer());return {width:b.readUInt32BE(16),height:b.readUInt32BE(20),close(){}};};
async function glb(path){const b=await readFile(new URL(path,import.meta.url));return new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'');}
async function avatar(){
 const asset=await glb('../src/Avatar-2008.glb'),model=asset.scene;
 model.updateMatrixWorld(true);let box=new T.Box3().setFromObject(model);model.scale.multiplyScalar(6/box.getSize(new T.Vector3()).y);box.setFromObject(model);const center=box.getCenter(new T.Vector3());model.position.sub(new T.Vector3(center.x,box.min.y,center.z));
 const mixer=new T.AnimationMixer(model),hold=asset.animations.find(c=>c.name==='ToolHold'),action=mixer.clipAction(new T.AnimationClip('ToolHold',hold.duration,hold.tracks.filter(t=>t.name.includes('RightShoulder'))));action.play();mixer.update(.2);model.updateMatrixWorld(true);model.traverse(o=>o.skeleton?.update());
 return {model,actions:{ToolHold:action},mixer};
}
test('EpikCola loads with the uploaded texture, finite geometry and a transparent model icon',async()=>{
 const {scene}=await glb('../epikblox-blank/public/assets/epikcola/epikcola.glb');
 let meshes=0;scene.traverse(o=>{if(!o.isMesh)return;meshes++;for(const attribute of Object.values(o.geometry.attributes))assert(Array.from(attribute.array).every(Number.isFinite));for(const m of [].concat(o.material))assert(m.map?.image?.width>0);});
 assert(meshes>0);const size=new T.Box3().setFromObject(scene).getSize(new T.Vector3());assert(Math.abs(size.y-1.5)<.0001);assert(size.x>.9&&size.x<1);
 const icon=await readFile(new URL('../epikblox-blank/public/assets/epikcola/icon.png',import.meta.url));assert.equal(icon.readUInt32BE(16),256);assert.equal(icon[25],6,'RGBA PNG');
});
test('original grip changes bring the can to the mouth and keep arm animation intact',async()=>{
 const actor=await avatar(),{scene}=await glb('../epikblox-blank/public/assets/epikcola/epikcola.glb');
 const bone=actor.model.getObjectByName('RightShoulder'),before=bone.quaternion.clone();
 const holder=createColaHolder(actor,scene);actor.model.updateMatrixWorld(true);
 const holding=holder.getWorldPosition(new T.Vector3()),holdingUp=new T.Vector3(0,1,0).transformDirection(holder.matrixWorld);
 assert(holding.x< -1.5&&holding.z>1.5);assert(holdingUp.y>.999);
 poseCola(holder,true);actor.model.updateMatrixWorld(true);
 const drinking=holder.getWorldPosition(new T.Vector3()),rim=holder.localToWorld(new T.Vector3(0,.75,0));
 const head=new T.Box3().setFromObject(actor.model.getObjectByName('Head'),true),mouth=head.getCenter(new T.Vector3());mouth.z=head.max.z;
 assert(drinking.x>holding.x+1.5);assert(drinking.y>holding.y+.5);assert(rim.distanceTo(mouth)<.35,'can rim meets the front of the face');
 const up=new T.Vector3(0,1,0).transformDirection(holder.matrixWorld);assert(up.z<-.7&&up.y>.6,'original drinking tilt');
 assert(bone.quaternion.equals(before),'tool grip does not replace the avatar arm animation');
 actor.mixer.update(.5);actor.model.updateMatrixWorld(true);assert(bone.quaternion.angleTo(before)<.0001);
 poseCola(holder,false);actor.model.updateMatrixWorld(true);assert(holder.getWorldPosition(new T.Vector3()).distanceTo(holding)<.0001);
 holder.removeFromParent();assert(bone.quaternion.angleTo(before)<.0001);
});
test('every radio entry now has a local playable recording URL',()=>{
 assert.equal(SONGS.length,9);assert.equal(new Set(SONGS.map(song=>song.id)).size,9);
 for(const song of SONGS)assert(/^\/(assets\/boombox|secret-button)\/[^?]+\.mp3$/.test(song.url),song.title);
});
