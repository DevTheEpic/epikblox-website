import test from 'node:test';
import assert from 'node:assert/strict';
import {handlePageRequest} from '../src/not-found.js';
import {handleMultiplayerTicket} from '../src/multiplayer.js';
import {profilePhase,createProfileRig,createSurfaceProfile} from '../epikblox-blank/public/view-kernel.js';
import {readFile} from 'node:fs/promises';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {Lensflare} from 'three/addons/objects/Lensflare.js';
import {Box3,Vector3,Scene,Mesh,BoxGeometry,MeshBasicMaterial} from 'three';
test('basis joints remain finite while limbs grow independently in different directions',async()=>{
 const bytes=await readFile(new URL('../epikblox-blank/public/assets/runtime/volume-set.glb',import.meta.url));
 const {scene}=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
 const rig=createProfileRig(scene),meshes=[];scene.traverse(o=>{if(o.isMesh)meshes.push(o);});
 const measure=t=>{rig.update(t);for(const mesh of meshes)mesh.computeBoundingBox();return new Box3().setFromObject(rig.root).getSize(new Vector3());};
 const original=measure(0),middle=measure(11),final=measure(13.9);
 assert.equal(profilePhase(0).turn,0);assert.equal(profilePhase(6.5).turn,1);
 assert.equal(profilePhase(7).dark,1);assert.equal(profilePhase(8).stretch,0);
 assert.equal(profilePhase(14).black,0);assert.equal(profilePhase(14.35).black,1);
 assert(final.y>original.y*5);assert(final.x>original.x*8);assert(middle.y>original.y*2);
 const left=scene.getObjectByName('Bone023'),right=scene.getObjectByName('Bone034');assert(!left.quaternion.equals(right.quaternion));
 for(let t=8.8;t<14;t+=.08){const size=measure(t);assert(size.toArray().every(n=>Number.isFinite(n)&&n>0&&n<500));}
 assert(measure(0).distanceTo(original)<1e-5,'poses are absolute and return exactly to their rest state');
 rig.dispose();
});
test('surface changes make bright materials shadowy and restore the original objects',()=>{
 const scene=new Scene(),material=new MeshBasicMaterial({color:0xffffff}),mesh=new Mesh(new BoxGeometry(),material);scene.add(mesh);const flare=new Lensflare();scene.add(flare);
 const surface=createSurfaceProfile(scene);surface.update(7);assert.equal(flare.visible,false);assert(mesh.material.color.r<.007);assert.equal(material.color.r,1);
 const late=new Mesh(new BoxGeometry(),new MeshBasicMaterial({color:0xff0000}));scene.add(late);surface.update(8);assert(late.material.color.r<.007);
 surface.dispose();assert.equal(flare.visible,true);flare.dispose();assert.equal(mesh.material,material);assert.equal(late.material.color.r,1);
 mesh.geometry.dispose();material.dispose();late.geometry.dispose();late.material.dispose();
});
test('403 exit serves its error page with the correct status for GET and HEAD',async()=>{
 const env={ASSETS:{fetch:async request=>new Response(request.method==='HEAD'?null:'<h1>Access denied</h1>')}};
 for(const method of ['GET','HEAD']){const response=await handlePageRequest(new Request('https://epik.test/403',{method}),env);assert.equal(response.status,403);assert.equal(response.headers.get('Cache-Control'),'no-store');assert.equal(await response.text(),method==='HEAD'?'':'<h1>Access denied</h1>');}
 const response=await handlePageRequest(new Request('https://epik.test/404'),env);assert.equal(response.status,404);
});
test('only the server-issued account number enters the signed multiplayer ticket',async()=>{
 const response=await handleMultiplayerTicket(new Request('https://epik.test/api/multiplayer-ticket',{method:'POST',headers:{Origin:'https://epik.test','Content-Type':'application/json'},body:JSON.stringify({playerId:4,name:'Bustus'})}),{MULTIPLAYER_SECRET:'x'.repeat(40),MULTIPLAYER_URL:'wss://epikblox-website.onrender.com/'},async()=>({_id:'fixture',username:'Fixture',playerId:30,data:{}}));
 const {token}=await response.json(),payload=JSON.parse(Buffer.from(token.split('.')[0],'base64url'));
 assert.equal(payload.playerId,30);assert.equal(payload.name,'Fixture');
});
