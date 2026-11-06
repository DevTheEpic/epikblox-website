import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {transform} from 'esbuild';
import {Vector3,Box3,PerspectiveCamera,Group} from 'three';
import * as THREE from 'three';
import {loadAvatarGLB} from '../src/avatar-svg.js';
import {deathParts} from '../epikblox-blank/public/r15-breakup86.js';
import {healthState,nameplateFontSize,nameplateOpacity,createNameplate2017} from '../epikblox-blank/public/nameplate-2017.js';
import {patchGameHealth86} from '../src/game-health86.js';
import {patchGameAvatar86,patchAvatarSurfaces86} from '../src/avatar-fixes86.js';
import {patchAvatarPreview75} from '../src/avatar-view75.js';
import {patchAvatarPreview85} from '../src/avatar-rig-client85.js';
import {r15ClothingTemplate} from '../src/r15-clothing86.js';
const model=()=>fs.readFile(new URL('../dist/assets/avatar/r15/Avatar-R15.glb',import.meta.url)).then(loadAvatarGLB);

test('R15 head matches R6 dimensions and every body vertex carries native clothing UVs',async()=>{
 const gltf=await model();gltf.scene.updateMatrixWorld(true);const head=gltf.scene.getObjectByName('Head'),box=new Box3();head.skeleton.update();for(let i=0;i<head.geometry.attributes.position.count;i++)box.expandByPoint(head.getVertexPosition(i,new Vector3()));
 const size=box.getSize(new Vector3()).toArray();for(const [i,expected]of [1.236490011,1.241220236,1.236400604].entries())assert.ok(Math.abs(size[i]-expected)<.00001);
 gltf.scene.traverse(mesh=>{if(!mesh.isMesh)return;const uv=mesh.geometry.attributes._epikclothinguv;assert.equal(uv.count,mesh.geometry.attributes.position.count);for(let i=0;i<uv.count;i++){assert.equal(uv.getZ(i),mesh===head?0:1);assert.ok(uv.getX(i)>=-.01&&uv.getX(i)<=1.01,'u '+uv.getX(i));assert.ok(uv.getY(i)>=-.01&&uv.getY(i)<=1.01,'v '+uv.getY(i));}});
});
test('R15 death partitions all triangles into fifteen independently disposable rigid pieces',async()=>{
 const gltf=await model(),parts={};gltf.scene.updateMatrixWorld(true);gltf.scene.traverse(m=>{if(m.isMesh){parts[m.name.toLowerCase()]=m;m.skeleton.update();}});
 let total=0;for(const p of Object.values(parts))total+=p.geometry.index.count;const split=deathParts({rigType:'R15',model:gltf.scene,parts});assert.equal(split.entries.length,15);assert.equal(new Set(split.entries.map(e=>e[0])).size,15);assert.ok(split.entries.some(e=>e[0]==='LeftHand'));assert.ok(split.entries.some(e=>e[0]==='RightFoot'));
 let triangles=0,disposals=0;for(const [name,frame,piece,source]of split.entries){assert.equal(frame,name+'Frame');assert.notEqual(piece.geometry,source.geometry);assert.equal(piece.skeleton,source.skeleton);assert.ok(piece.geometry.attributes._epikclothinguv);triangles+=piece.geometry.index.count;piece.geometry.addEventListener('dispose',()=>disposals++);const ids=piece.geometry.index;for(let i=0;i<ids.count;i++){const v=ids.getX(i);assert.equal(piece.skeleton.bones[piece.geometry.attributes.skinIndex.getX(v)].name,frame);assert.equal(piece.geometry.attributes.skinWeight.getX(v),1);}}
 assert.equal(triangles,total);split.dispose();assert.equal(disposals,15);split.dispose();assert.equal(disposals,15);
 assert.equal(deathParts({rigType:'R6',parts}).entries.length,6);
});
test('native game and avatar preview patches preserve valid JS and are idempotent',async()=>{
 const source=await fs.readFile(new URL('../qa/native86/game85.js',import.meta.url),'utf8');const health=patchGameHealth86(source),game=patchGameAvatar86(health.source);await transform(game.source);assert.equal(game.r15FixesReady,true);assert.equal(patchGameAvatar86(game.source).source,game.source);assert.match(game.source,/jg\(__surface\)/);assert.match(game.source,/finally\{__parts.dispose\(\)\}/);assert.match(game.source,/safechat.js\?v=86/);assert.match(game.source,/assets\/cursors-86\/gun.svg/);assert.match(game.source,/assets\/cursors-86\/locked.svg/);
 const raw=await fs.readFile(new URL('../qa/native85/avatar-preview.js',import.meta.url),'utf8'),preview=patchAvatarSurfaces86(patchAvatarPreview85(patchAvatarPreview75(raw)));await transform(preview);assert.equal(patchAvatarSurfaces86(preview),preview);assert.match(preview,/_epikclothinguv/);assert.match(preview,/Avatar-R15.glb\?v=93/);
});
test('health values cover full, damage, overheal, invalid maximum, death and revival',()=>{
 assert.deepEqual(healthState({health:100,maxHealth:100}),{maximum:100,value:100,fraction:1});assert.equal(healthState({health:50,maxHealth:200}).fraction,.25);assert.equal(healthState({health:500,maxHealth:200}).value,200);assert.equal(healthState({health:100,maxHealth:0}).fraction,0);assert.equal(healthState({health:100,dead:true}).value,0);assert.equal(healthState({health:75,dead:false}).value,75);assert.equal(healthState({health:-1}).value,0);
 assert.deepEqual([19,20,49,50].map(nameplateFontSize),[24,18,18,12]);assert.equal(nameplateOpacity(95),.5);assert.equal(nameplateOpacity(101),0);
});
test('nameplate follows the head, preserves partial health updates and hides on death or out of range',()=>{
 const ctx=new Proxy({},{get:(o,k)=>o[k]||(()=>{}),set:(o,k,v)=>(o[k]=v,true)}),doc={documentElement:{dataset:{}},createElement:()=>({getContext:()=>ctx}),defaultView:{innerHeight:720}},root=new Group(),model=new Group();root.add(model);const actor={root,model,headPoint:new Vector3(0,5,0)},camera=new PerspectiveCamera(50,1,.1,1000);camera.position.set(0,5,15);camera.lookAt(0,5,0);camera.updateMatrixWorld();const plate=createNameplate2017(actor,{engine:THREE,document:doc});plate.status({name:'Player',health:25,maxHealth:100});plate.status({team:'#00ff00'});plate.update(camera);assert.equal(plate.label.visible,true);assert.equal(plate.label.userData.health,25);const next=new Group(),head=new Group();head.name='HeadFrame';head.position.y=5;next.add(head);root.remove(model);root.add(next);actor.model=next;plate.update(camera);head.position.y=6;plate.update(camera);assert.equal(plate.label.position.y,7.5);plate.status({dead:true});plate.update(camera);assert.equal(plate.label.visible,false);plate.status({dead:false,health:100});plate.update(camera);assert.equal(plate.label.visible,true);camera.position.z=110;camera.updateMatrixWorld();plate.update(camera);assert.equal(plate.label.visible,false);plate.dispose();assert.equal(root.children.length,1);
});
test('server R15 texture composition keeps shirt above pants and preserves transparent skin',()=>{
 const image=rgba=>({width:1,height:1,pixels:new Uint8ClampedArray(rgba)}),clothes={pants:image([0,0,255,255]),shirt:image([255,0,0,128])};const torso=r15ClothingTemplate('00ff00','torso',clothes),arm=r15ClothingTemplate('00ff00','leftarm',clothes),leg=r15ClothingTemplate('00ff00','leftleg',clothes);assert.deepEqual([...leg.pixels.slice(0,4)],[0,0,255,255]);assert.deepEqual([...arm.pixels.slice(0,4)],[128,127,0,255]);assert.deepEqual([...torso.pixels.slice(0,4)],[128,0,127,255]);
});
