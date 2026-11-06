import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';
import {loadAvatarGLB} from '../src/avatar-svg.js';import {applyAvatarPackage} from '../epikblox-blank/public/avatar-package.js';import {deathParts} from '../epikblox-blank/public/r15-breakup86.js';import {toolAnchor88} from '../epikblox-blank/public/tool-grip88.js';import {patchToolGrips88} from '../src/body-fixes88.js';import {bodyTypeFor,canChooseBodyType,BASE2_ID} from '../src/avatar-rig.js';import {AnimationMixer,Vector3,Group} from 'three';import {transform} from 'esbuild';
const read=p=>fs.readFile(new URL('../'+p,import.meta.url));
function parts(g){const p={};g.scene.traverse(m=>{if(m.isMesh)p[m.name.toLowerCase().replace(/[^a-z]/g,'')]=m;});return p;}
test('package selection determines rig, old flags and forged identities cannot select it',()=>{
 assert.equal(canChooseBodyType({playerId:4,username:'Bustus'}),false);assert.equal(bodyTypeFor({playerId:4,username:'Bustus',data:{bodyType:'R15'}}),'R6');
 const u={playerId:4,username:'Bustus',data:{ownedItems:[BASE2_ID],equippedItems:[BASE2_ID]}};assert.equal(bodyTypeFor(u),'R15');assert.equal(bodyTypeFor({...u,playerId:5}),'R6');assert.equal(bodyTypeFor({...u,data:{equippedItems:[BASE2_ID]}}),'R6');
});
test('rounded head crowns have upward normals and retain dimensions on both bodies',async()=>{
 for(const path of ['src/Avatar-2008.glb','dist/assets/bodies90/base2.glb']){const g=await loadAvatarGLB(await read(path)),h=parts(g).head.geometry,p=h.attributes.position,n=h.attributes.normal;h.computeBoundingBox();const top=h.boundingBox.max.y,min=h.boundingBox.min.y;let crown=0;for(let i=0;i<p.count;i++){assert.ok(Number.isFinite(n.getX(i)+n.getY(i)+n.getZ(i)));assert.ok(Math.abs(new Vector3().fromBufferAttribute(n,i).length()-1)<.001);if(p.getY(i)>top-.04){assert.ok(n.getY(i)>.8);crown++;}}assert.ok(crown>30);assert.ok(top-min>1.2&&top-min<1.3);}
});
test('base2 checker stays out of equipped appearance and its fifteen parts animate and detach',async()=>{
 const g=await loadAvatarGLB(await read('dist/assets/avatar/r15/Avatar-R15.glb')),pack=await loadAvatarGLB(await read('dist/assets/bodies90/base2.glb')),p=parts(g);applyAvatarPackage(p,pack.scene);assert.equal(p.torso.material.map,null);assert.equal(p.head.material.map,null);const mix=new AnimationMixer(g.scene);
 for(const name of ['Run','Climb','Swim','ToolHold','ToolSlash']){mix.stopAllAction();mix.clipAction(g.animations.find(a=>a.name===name)).play();mix.update(.2);g.scene.updateMatrixWorld(true);for(const m of Object.values(p)){m.skeleton.update();for(let i=0;i<m.geometry.attributes.position.count;i+=19)assert.ok(m.getVertexPosition(i,new Vector3()).toArray().every(Number.isFinite));}}
 const d=deathParts({rigType:'R15',model:g.scene,parts:p});assert.equal(d.entries.length,15);d.dispose();
});
test('R15 tools attach to the hand and keep the calibrated grip through tool animations',async()=>{
 const g=await loadAvatarGLB(await read('dist/assets/avatar/r15/Avatar-R15.glb')),actor={rigType:'R15',model:g.scene,root:new Group()},mount=toolAnchor88(actor);assert.equal(mount.parent.name,'RightHandFrame');assert.equal(toolAnchor88(actor),mount);const mix=new AnimationMixer(g.scene);
 for(const name of ['ToolHold','ToolSlash','ToolLunge']){mix.stopAllAction();mix.clipAction(g.animations.find(a=>a.name===name)).play();mix.update(.2);g.scene.updateMatrixWorld(true);const p=mount.localToWorld(new Vector3(-.5,-1.5,0)),grip=mount.parent.localToWorld(new Vector3(0,-.149999633,0));assert.ok(p.distanceTo(grip)<1e-5);}
 const source=patchToolGrips88((await read('qa/native86/game85.js')).toString());await transform(source);assert.equal(patchToolGrips88(source),source);
});

import {ensureExperimentalPackages} from '../src/experimental-packages87.js';
import {memoryDB} from './helpers/memory-db.js';
test('package replacement removes old listings and links, preserves other data, and stays deleted on repeated setup',async()=>{
 const old=['a8710001-0000-4000-8000-000000000001','a8710002-0000-4000-8000-000000000002'];
 const db=memoryDB({users:[{_id:'owner',playerId:4,username:'Bustus',coins:99,data:{bodyType:'R15',ownedItems:[...old,'shirt'],equippedItems:[old[1],'shirt']}},{_id:'other',playerId:5,username:'Other',data:{ownedItems:[old[0],'hat'],equippedItems:['hat']}}],creations:[...old.map(_id=>({_id,ownerId:'owner'})),{_id:'shirt',ownerId:'owner'},{_id:'hat',ownerId:'other'}]});
 let reads=0;const env={ASSETS:{fetch:async()=>{reads++;return new Response(await read('dist/assets/bodies90/base2.glb'));}}};
 await ensureExperimentalPackages(db,env);assert.equal(reads,1);assert.deepEqual(db.rows.creations.map(r=>r._id).sort(),[BASE2_ID,'shirt','hat'].sort());
 const owner=db.rows.users[0];assert.equal(owner.coins,99);assert.equal(owner.data.bodyType,undefined);assert.deepEqual(owner.data.ownedItems,['shirt',BASE2_ID]);assert.deepEqual(owner.data.equippedItems,['shirt',BASE2_ID]);assert.deepEqual(db.rows.users[1].data,{ownedItems:['hat'],equippedItems:['hat']});assert.equal(db.rows.creations.find(r=>r._id===BASE2_ID).ownerName,'Bustus');
 await db.collection('creations').deleteOne({_id:BASE2_ID});await ensureExperimentalPackages(db,env);const reconnect=memoryDB(db.rows);await ensureExperimentalPackages(reconnect,env);assert.equal(reads,1);assert.equal(await reconnect.collection('creations').findOne({_id:BASE2_ID}),null);
});
