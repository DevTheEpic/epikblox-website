import test from 'node:test';
import assert from 'node:assert/strict';
import {handlePageRequest} from '../src/not-found.js';
import {handleMultiplayerTicket} from '../src/multiplayer.js';
import {createProfileRig,createProfileVisibility} from '../epikblox-blank/public/view-kernel.js';
import {readFile} from 'node:fs/promises';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {Box3,Vector3,PerspectiveCamera,Group} from 'three';

test('the basis keeps its original proportions and releases its resources once',async()=>{
 const bytes=await readFile(new URL('../epikblox-blank/public/assets/runtime/volume-set.glb',import.meta.url));
 const {scene}=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
 const rig=createProfileRig(scene),size=new Box3().setFromObject(rig.root).getSize(new Vector3());
 assert(Math.abs(size.y-10.5)<.01);assert(size.x<4);assert(size.z<2);
 let meshes=0,released=0;scene.traverse(object=>{if(object.isMesh){meshes++;object.geometry.addEventListener('dispose',()=>released++);}});
 const poses=[];scene.traverse(object=>{if(object.isBone)poses.push([object,object.position.clone(),object.quaternion.clone()]);});
 rig.root.position.set(30,0,60);rig.root.lookAt(0,0,0);rig.root.updateMatrixWorld(true);
 for(const [bone,p,q] of poses){assert(bone.position.equals(p));assert(bone.quaternion.equals(q));}
 rig.dispose();rig.dispose();assert.equal(released,meshes);
});
test('visibility requires the actual camera frustum and clear sight to a body sample',()=>{
 const camera=new PerspectiveCamera(65,1,.03,250),root=new Group();camera.position.set(0,5,0);camera.lookAt(0,5,60);root.position.set(0,0,60);
 let blocked=true,casts=0;const wall={userData:{map:true,part:0},isSensor:()=>false};
 const physics={map:{parts:[{alpha:1}]},ray(eye,direction,distance,mine,predicate){casts++;assert(distance>45&&distance<70);return blocked&&predicate(wall)?{timeOfImpact:30}:null;}};
 const visible=createProfileVisibility(camera,physics,{});assert.equal(visible(root),false);blocked=false;assert.equal(visible(root),true);
 camera.lookAt(0,5,-60);casts=0;assert.equal(visible(root),false);assert.equal(casts,0);
 camera.lookAt(0,5,60);blocked=true;physics.map.parts[0].alpha=.1;assert.equal(visible(root),true,'nearly transparent parts do not conceal the figure');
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
