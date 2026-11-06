import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as T from 'three';
import R from '@dimforge/rapier3d-compat';
import {JSDOM} from 'jsdom';
import {transform} from 'esbuild';
import {createFallingAccessories} from '../epikblox-blank/public/death-accessories78.js';
import {createSpawnBubble} from '../epikblox-blank/public/game-effects-72.js';
import {handleGameLighting} from '../src/game-lighting.js';
import {patchGameClient78} from '../src/game-client-78.js';
import {handleRecentGames,recentGameCards,recentHomeHTML} from '../src/recent-games78.js';
import {renderRecentGames,loadRecentGames} from '../epikblox-blank/public/recent-games78.js';
await R.init();
const bake=(mesh,inverse)=>mesh.geometry.clone().applyMatrix4(new T.Matrix4().multiplyMatrices(inverse,mesh.matrixWorld));
const db={collection:()=>({find:()=>({toArray:async()=>[]})})};

test('dead accessories pass through a solid floor, while body physics and equipment are untouched',()=>{
 const world=new R.World({x:0,y:-40,z:0});world.createCollider(R.ColliderDesc.cuboid(20,1,20));
 const body=world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0,5,0));world.createCollider(R.ColliderDesc.cuboid(.5,.5,.5),body);
 const scene=new T.Scene(),model=new T.Group(),hat=new T.Group(),mesh=new T.Mesh(new T.BoxGeometry(2,1,2),new T.MeshBasicMaterial());
 hat.userData.accessoryId='test';mesh.userData.avatarAccessory=true;hat.position.y=6;hat.add(mesh);model.add(hat);scene.add(model);
 const f=createFallingAccessories({scene,physics:{world},actor:{model}},bake,m=>m.clone());
 assert.equal(f.pieces.length,1);assert.equal(world.colliders.len(),2);assert.equal(world.bodies.len(),1);
 for(let i=0;i<60;i++){world.step();f.update(1/60);}
 assert.ok(f.pieces[0].root.position.y<0);assert.ok(body.translation().y>=1.4);assert.equal(hat.parent,model);assert.equal(mesh.visible,true);
 let releases=0;f.pieces[0].root.children[0].geometry.addEventListener('dispose',()=>releases++);
 for(let i=0;i<360;i++)f.update(1/60);assert.equal(f.pieces[0].root.parent,null);f.dispose();f.dispose();assert.equal(releases,1);
 assert.equal(world.colliders.len(),2);world.free();mesh.geometry.dispose();mesh.material.dispose();
});
test('force field particles follow protection and release their geometry/material',()=>{
 const model=new T.Group(),body=new T.Mesh(new T.BoxGeometry(4,6,2),new T.MeshBasicMaterial());model.add(body);
 const shield=createSpawnBubble(model,{body});assert.equal(shield.particles.count,3);assert.equal(shield.particles.parent,shield.outlines[0]);
 shield.update(4,true);assert.equal(shield.particles.material.uniforms.time.value,4);assert.equal(shield.outlines[0].visible,true);
 shield.update(5,false);assert.equal(shield.outlines[0].visible,false);
 let disposed=0;shield.particles.geometry.addEventListener('dispose',()=>disposed++);shield.particles.material.addEventListener('dispose',()=>disposed++);shield.dispose();assert.equal(disposed,2);
});
test('new death patch composes with the actual deployed engine and all prior patches',async()=>{
 const raw=await fs.readFile(new URL('../qa/base/game.js',import.meta.url),'utf8'),env={ASSETS:{fetch:async()=>new Response(raw)}};
 const status=await (await handleGameLighting(new Request('https://test/api/client-lighting'),env)).json();
 assert.equal(status.deathAccessoriesReady,true);assert.equal(status.physicsReady,true);assert.equal(status.swimmingReady,true);
 const source=await (await handleGameLighting(new Request('https://test/game.js'),env)).text();
 assert.match(source,/__epikFalling78/);assert.match(source,/game-effects-72.js\?v=80/);assert.match(source,/setCollisionGroups\(262149\)/);await transform(source,{loader:'js'});
 assert.equal(patchGameClient78(source).source,source);assert.throws(()=>patchGameClient78(raw.replace('"Fallen_"','"Other_"')),/missing/);
});
test('history sorts most recent first, deduplicates, skips unavailable places and caps at five',async()=>{
 const ids=['crossroads','doomspire','fencing','midnight-sword-fight','speeding-wall','moon-falling','terrian-test'];
 const history=ids.map((id,i)=>({_id:id,lastPlayedAt:new Date(1000+i*1000)}));history.push({_id:'crossroads',lastPlayedAt:new Date(20000)},{_id:'community-999',lastPlayedAt:new Date(30000)});
 const games=await recentGameCards(db,history);assert.deepEqual(games.map(g=>g.id),['crossroads','terrian-test','moon-falling','speeding-wall','midnight-sword-fight']);
});
test('recent history is private, read-only and uses signed play events for the session account',async()=>{
 let calls=0,query;
 const store={collection(name){assert.equal(name,'statsEvents');return {createIndex:async()=>{},aggregate(pipeline,options){calls++;query=pipeline;assert.ok(options.maxTimeMS<=2500);return {toArray:async()=>[]};}};}};
 const use=(_env,fn)=>fn(store),user=async()=>({_id:'self'});
 assert.equal((await handleRecentGames(new Request('https://test/api/games/recent'),{},async()=>null,use)).status,401);
 assert.equal((await handleRecentGames(new Request('https://test/api/games/recent',{method:'POST'}),{},user,use)).status,405);assert.equal(calls,0);
 const response=await handleRecentGames(new Request('https://test/api/games/recent?userId=other'),{},user,use);
 assert.deepEqual(query[0],{$match:{userId:'self',kind:'play'}});assert.equal(response.headers.get('cache-control'),'private, no-store');assert.deepEqual(await response.json(),{games:[]});
});
test('home markup drops featured entries before paint and keeps other sections unchanged',async()=>{
 const html=await fs.readFile(new URL('../qa/base/new/index.html',import.meta.url),'utf8');
 for(const path of ['/new','/new/','/new/home/','/new/index.html']){const changed=recentHomeHTML(html,path),doc=new JSDOM(changed).window.document;assert.equal(doc.querySelector('#recently-visited-places h3').textContent,'Recent Games');assert.equal(doc.querySelectorAll('#recent-games78 .game-card').length,0);assert.ok(doc.getElementById('new-community-games'));}
 assert.equal(recentHomeHTML(html,'/new/games/'),html);
});
test('recent cards are safe, contain only five and retain newest-first ordering',()=>{
 const {window}=new JSDOM('<ul id="list"></ul>',{url:'https://test/new/'}),doc=window.document,list=doc.getElementById('list');
 const games=Array.from({length:7},(_,i)=>({id:String(i),name:i===0?'<img onerror=alert(1)>':'Game '+i,url:'/games/crossroads/',thumbnail:'/assets/places/crossroads.png'}));
 renderRecentGames(list,games,doc);assert.equal(list.children.length,5);assert.equal(list.firstChild.querySelector('.game-card-name').textContent,games[0].name);assert.equal(list.querySelector('a').getAttribute('href'),'/new/games/crossroads/');assert.equal(list.querySelectorAll('[onerror]').length,0);
 renderRecentGames(list,[],doc);assert.match(list.textContent,/Games you play/);window.close();
});
test('failed recent history fetch shows retry rather than featured or invented games',async()=>{
 const {window}=new JSDOM('<ul id="list"></ul>',{url:'https://test/new/'}),list=window.document.getElementById('list');
 await loadRecentGames(list,window.document,async()=>new Response('',{status:503}));assert.equal(list.querySelector('button').textContent,'Retry');assert.equal(list.querySelectorAll('a').length,0);window.close();
});
