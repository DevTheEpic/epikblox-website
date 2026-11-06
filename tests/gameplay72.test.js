import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as T from 'three';
import {createBalancedRenderQuality,lowPowerDevice,updateMovementPlayback} from '../epikblox-blank/public/gameplay-72.js';
import {createSpawnBubble,createRocketExplosion,updateRocketExplosion,disposeExplosions} from '../epikblox-blank/public/game-effects-72.js';
import {patchGameClient72} from '../src/game-client-72.js';
import {patchGameLighting} from '../src/game-lighting.js';
import {patchGamePhysics} from '../src/game-physics.js';

test('Alexa quality starts sharp, reduces shadow cost first and bounds resolution changes',()=>{
 const surface={navigator:{userAgent:'Silk/122.0',hardwareConcurrency:4},devicePixelRatio:2,matchMedia:()=>({matches:true})};
 assert.equal(lowPowerDevice(surface),true);let ratio=1;
 const renderer={getPixelRatio:()=>ratio,setPixelRatio:v=>ratio=v,shadowMap:{}},scene=new T.Scene(),light=new T.DirectionalLight();scene.add(light);
 const quality=createBalancedRenderQuality(renderer,{surface});quality.bindScene(scene);
 assert.equal(ratio,1);assert.equal(light.shadow.mapSize.x,1024);
 for(let i=0;i<125;i++)quality.sample(.05);
 assert.equal(light.shadow.mapSize.x,512);assert.equal(ratio,1);
 for(let i=0;i<3000;i++)quality.sample(.05);
 assert.ok(ratio>=.85);assert.equal(renderer.shadowMap.autoUpdate,false);
 quality.setMode(10);assert.equal(ratio,1);assert.equal(light.shadow.mapSize.x,4096);
});
test('movement rates pause idle climbing, scale with real travel and leave tool actions untouched',()=>{
 let rate;const actor={root:new T.Object3D(),action:{setEffectiveTimeScale:n=>rate=n},toolAction:{timeScale:1}};
 updateMovementPlayback(actor,{state:'Walk',speed:8},1/60);assert.equal(rate,.5);
 updateMovementPlayback(actor,{state:'Climb'},1/60);assert.equal(rate,0);
 actor.root.position.y+=.15;updateMovementPlayback(actor,{state:'Climb'},1/60);assert.ok(Math.abs(rate-1)<1e-8);
 actor.root.position.y-=.075;updateMovementPlayback(actor,{state:'Climb'},1/60);assert.ok(Math.abs(rate-.5)<1e-8);
 updateMovementPlayback(actor,{state:'Jump'},1/60);assert.equal(rate,1);assert.equal(actor.toolAction.timeScale,1);
});
test('spawn shield is one blue bubble and follows server protection without touching body materials',()=>{
 const model=new T.Group(),body=new T.Mesh(new T.BoxGeometry(4,6,2),new T.MeshBasicMaterial({color:'red'}));model.add(body);
 const shield=createSpawnBubble(model,{body}),mesh=shield.outlines[0];assert.equal(shield.outlines.length,1);assert.equal(mesh.visible,false);
 shield.update(2,true);assert.equal(mesh.visible,true);assert.equal(shield.material.uniforms.time.value,2);assert.equal(body.material.color.getHexString(),'ff0000');
 shield.update(3,false);assert.equal(mesh.visible,false);shield.dispose();assert.equal(mesh.parent,null);body.geometry.dispose();body.material.dispose();
});
test('explosion effects are bounded, expire and release their GPU resources',()=>{
 const scene=new T.Scene(),effects=[];let geometries=0,materials=0;
 for(let i=0;i<15;i++){const mesh=createRocketExplosion([i,0,0]);scene.add(mesh);mesh.geometry.addEventListener('dispose',()=>geometries++);mesh.material.addEventListener('dispose',()=>materials++);effects.push({mesh,age:0});}
 assert.equal(scene.children.length,12);assert.equal(effects[0].mesh.count,12);assert.equal(geometries,3);
 for(let i=0;i<75;i++)for(const effect of effects)updateRocketExplosion(effect,1/60);
 assert.equal(scene.children.length,0);assert.equal(geometries,15);assert.equal(materials,15);disposeExplosions();assert.equal(materials,15);
});
test('client patch composes with existing lighting and physics, compiles, and rejects unfamiliar bundles',async()=>{
 const raw=await fs.readFile(new URL('../qa/base/game.js',import.meta.url),'utf8'),base=patchGamePhysics(patchGameLighting(raw).source).source;
 const out=patchGameClient72(base);assert.equal(out.clientReady,true);assert.equal(patchGameClient72(out.source).source,out.source);
 assert.ok(out.source.includes('__epikPhysics71(this.world)'));assert.ok(out.source.includes('__epikGlobalShadows66'));
 assert.throws(()=>patchGameClient72(base.replace('"SpawnForceField"','"UnknownShield"')),/Shield/);
 const {transform}=await import('esbuild');await transform(out.source,{loader:'js'});
});
