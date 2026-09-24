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
test('the original Bloxy Cola mesh loads with Epik artwork and a transparent model icon',async()=>{
 const {scene}=await glb('../epikblox-blank/public/assets/epikcola/epikcola.glb');
 let meshes=0;scene.traverse(o=>{if(!o.isMesh)return;meshes++;for(const attribute of Object.values(o.geometry.attributes))assert(Array.from(attribute.array).every(Number.isFinite));for(const m of [].concat(o.material))assert(m.map?.image?.width>0);});
 assert(meshes>0);const size=new T.Box3().setFromObject(scene).getSize(new T.Vector3());assert(Math.abs(size.y-1.5)<.0001);assert(size.x>.84&&size.x<.86);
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
test('original can triangles are preserved and the Epik label wraps every side without crossing a cap',async()=>{
 const root=new URL('../epikblox-blank/public/assets/epikcola/',import.meta.url);
 const source=await readFile(new URL('bloxy-cola-10470609.mesh',root),'utf8');
 const vectors=[...source.matchAll(/\[([^\]]+)\]/g)].map(m=>m[1].split(',').map(Number)),original=vectors.filter((_,i)=>i%3===0);
 const {scene}=await glb('../epikblox-blank/public/assets/epikcola/epikcola.glb'),mesh=scene.getObjectByName('EpikCola');
 const geometry=mesh.geometry,position=geometry.attributes.position,uv=geometry.attributes.uv;
 assert.equal(geometry.index.count,144*3);assert.equal(position.count,original.length);
 const min=[0,1,2].map(k=>Math.min(...original.map(p=>p[k]))),max=[0,1,2].map(k=>Math.max(...original.map(p=>p[k])));
 const center=min.map((v,k)=>(v+max[k])/2),scale=1.5/(max[1]-min[1]);
 for(let i=0;i<position.count;i++)for(let k=0;k<3;k++)assert.ok(Math.abs(position.array[i*3+k]-(original[i][k]-center[k])*scale)<1e-6,'source geometry changed');
 const wraps=[];
 for(let i=0;i<position.count;i+=3) {
  const ys=[0,1,2].map(k=>position.getY(i+k));
  if(Math.max(...ys)-Math.min(...ys)<1.2)continue;
  const us=[0,1,2].map(k=>uv.getX(i+k));wraps.push(...us);
  assert.ok(Math.max(...us)-Math.min(...us)<.085,'a side crosses the UV seam');
  for(let k=0;k<3;k++)assert.ok(uv.getY(i+k)>.45&&uv.getY(i+k)<.993,'a side samples the metal caps or transparent border');
 }
 assert.equal(wraps.length,72);assert.ok(Math.max(...wraps)-Math.min(...wraps)>.98,'label does not wrap the full can');
 const file=await readFile(new URL('epikcola.glb',root)),length=file.readUInt32LE(12),json=JSON.parse(file.subarray(20,20+length)),bin=file.subarray(28+length);
 const view=json.bufferViews[json.images[0].bufferView];
 assert.deepEqual(bin.subarray(view.byteOffset,view.byteOffset+view.byteLength),await readFile(new URL('epikcola-texture.png',root)),'Epik Cola artwork was changed');
});
test('every radio entry now has a local playable recording URL',()=>{
 assert.equal(SONGS.length,9);assert.equal(new Set(SONGS.map(song=>song.id)).size,9);
 for(const song of SONGS)assert(/^\/(assets\/boombox|secret-button)\/[^?]+\.mp3$/.test(song.url),song.title);
});

test('drinking and lowering the can interpolate without snapping',async()=>{
 const actor=await avatar(),{scene}=await glb('../epikblox-blank/public/assets/epikcola/epikcola.glb');
 const holder=createColaHolder(actor,scene),start=holder.position.clone(),end=new T.Vector3(),q=new T.Quaternion(),s=new T.Vector3();
 holder.userData.poses.drink.decompose(end,q,s);
 poseCola(holder,true,.016);assert(holder.position.distanceTo(start)>0);assert(holder.position.distanceTo(end)>.8*start.distanceTo(end));
 for(let i=0;i<60;i++)poseCola(holder,true,1/60);assert(holder.position.distanceTo(end)<.001);
 const before=holder.position.clone();poseCola(holder,false,.016);assert(holder.position.distanceTo(before)<.15*start.distanceTo(end));
 for(let i=0;i<60;i++)poseCola(holder,false,1/60);assert(holder.position.distanceTo(start)<.001);
});
