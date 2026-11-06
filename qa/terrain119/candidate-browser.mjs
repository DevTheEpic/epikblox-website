// Isolated Linux Chromium/software-GPU approximation. The QA-only adapter disables
// multiplayer; this is not evidence of Windows WebView2 or two-client gameplay.
import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';
import {chromium} from '/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
import {patchGameplayLab97} from '../../src/game-feel97.js';
const root='/workspace/scratch/7f0fc0ed844b/source119/unpacked/EpikBlox-Social-Chat-61/native-desktop/build/preview/engine',out='stage119/candidate';await fs.mkdir(out,{recursive:true});
const manifest=JSON.parse(await fs.readFile(root+'/manifest.json')),game=patchGameplayLab97(await fs.readFile(root+'/game.js','utf8'),{mode:'baseline'}).replace('lab97:{stop:', 'lab97:{terrainUpdate:(dt,camera)=>Ve?.update(dt,camera),stop:'),html=(await fs.readFile(root+'/app-game.html','utf8')).replace('data-game="crossroads"','data-game="terrian-test"');
const errors=[],misses=[],requests=[],checks=[];const SITE='https://epikblox-website.justusguy421.workers.dev';
const user={loggedIn:true,playerId:0,username:'Local gameplay fixture',data:{}};
const browser=await chromium.launch({executablePath:'/tmp/epik118-chromium/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--single-process','--no-zygote','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-gpu-sandbox','--autoplay-policy=no-user-gesture-required']});
const context=await browser.newContext({viewport:{width:1280,height:800}}),page=await context.newPage();
page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
page.on('pageerror',e=>errors.push(e.message));page.on('requestfailed',r=>misses.push({url:r.url(),error:r.failure()?.errorText}));
await page.addInitScript(({user})=>{window.epikAppAccountReady=Promise.resolve(true);window.__fixtureUser=user;},{user});
await context.route('**/*',async r=>{const url=new URL(r.request().url()),key=decodeURIComponent(url.pathname);requests.push(key);
 if(url.origin!==SITE)return r.abort();
 if(key==='/play/crossroads/')return r.fulfill({body:html,contentType:'text/html'});
 if(key==='/join-game.js')return r.fulfill({body:"await window.epikAppAccountReady;const {startGame}=await import('/game.js');window.g=await startGame({user:window.__fixtureUser});window.__ready=true;",contentType:'text/javascript'});
 if(key==='/game.js')return r.fulfill({body:game,contentType:'text/javascript'});
 if(key==='/games'||key==='/games/'||key==='/new/games/')return r.fulfill({body:'<html><body><main>Games — QA return destination</main></body></html>',contentType:'text/html'});
 if(key.startsWith('/api/'))return r.fulfill({json:key==='/api/me'?user:key==='/api/policy'?{accepted:true,suspended:false}:key==='/api/friends'?{items:[]}:{}});
 const entry=manifest.files[key];if(entry)return r.fulfill({path:root+key,contentType:entry.type});
 misses.push({path:key});return r.fulfill({status:404,body:'Not in installed manifest'});
});
try{
 await page.goto(SITE+'/play/crossroads/');await page.waitForFunction(()=>window.__ready,{timeout:120000});await page.waitForTimeout(1000);
 await page.evaluate(async()=>{await g.terrainReady;g.lab97.stop();g.camera.position.set(95,72,120);g.controls.target.set(0,9,0);g.controls.update();g.lab97.advance(17);});
 await page.screenshot({path:out+'/terrain.png',timeout:120000});
 checks.push(await page.evaluate(()=>({name:'Terrain candidate',triangles:g.terrainSurfaces.reduce((n,m)=>n+(m.geometry.index?m.geometry.index.count:m.geometry.attributes.position.count)/3,0),revision:g.terrainRoot.userData.terrainRevision,renderCalls:g.renderer.info.render.calls})));

 const probes=await page.evaluate(async()=>{const {terrainHeightAt}=await import('/terrain-shape.js');const t=(await (await fetch('/maps/terrian-test.json')).json()).terrain;
 const out=[];for(const [x,z]of [[-48,56],[0,0],[44,-28],[-80,-80],[90,50]]){const hit=g.physics.ray({x,y:100,z},{x:0,y:-1,z:0},200,null,c=>!!c.userData?.terrain);out.push({x,z,visible:terrainHeightAt(t,x,z),collision:hit?100-hit.timeOfImpact:null});}return out;});
 for(const p of probes)assert.ok(Math.abs(p.visible-p.collision)<.002,JSON.stringify(p));checks.push({name:'Actual Rapier ground agrees with rendered heights',probes});
 const underwater=await page.evaluate(async()=>{const t=(await(await fetch('/maps/terrian-test.json')).json()).terrain;let i=t.heights.findIndex(h=>h===Math.min(...t.heights)),x=t.origin[0]+i%(t.columns+1)*t.cell,z=t.origin[1]+Math.floor(i/(t.columns+1))*t.cell;
 g.camera.position.set(x,t.waterLevel-2,z);g.controls.target.set(x+10,t.waterLevel-1,z);g.controls.update();g.lab97.terrainUpdate(.017,g.camera);g.renderer.render(g.scene,g.camera);return {underwater:g.scene.userData.underwater119,fog:g.scene.fog?.color.getHexString(),sky:g.skyScene.visible,x,z};});
 assert.equal(underwater.underwater,true);assert.equal(underwater.sky,false);checks.push({name:'Underwater blue volume',...underwater});await page.screenshot({path:out+'/underwater.png',timeout:120000});
 const restored=await page.evaluate(()=>{g.camera.position.y=24;g.controls.target.y=10;g.controls.update();g.lab97.terrainUpdate(.017,g.camera);g.renderer.render(g.scene,g.camera);return {underwater:g.scene.userData.underwater119,sky:g.skyScene.visible};});assert.equal(restored.underwater,false);assert.equal(restored.sky,true);checks.push({name:'Leaving water restores the sky',...restored});
 const quality=await page.evaluate(()=>{g.graphics.setMode(2);g.lab97.advance(17);return g.terrainRoot.getObjectByName('Water').material.uniforms.reflected.value;});assert.equal(quality,0);checks.push({name:'Low graphics disables reflection pass'});
 assert.equal(errors.length,0,JSON.stringify(errors));console.log(JSON.stringify({passed:checks.length,errors,misses}));
}finally{await fs.writeFile('qa/terrain119/candidate-browser.json',JSON.stringify({environment:'Linux Chromium with SwiftShader; isolated offline fixture, not multiplayer or Windows validation',checks,errors,misses,requestCount:requests.length},null,2));await browser.close();}
