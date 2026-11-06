// Isolated Linux Chromium/software-GPU approximation. The QA-only adapter disables
// multiplayer; this is not evidence of Windows WebView2 or two-client gameplay.
import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';
import {chromium} from '/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
import {patchGameplayLab97} from '../../src/game-feel97.js';
const mode=process.argv[2]||'candidate',root=mode==='baseline'?'/workspace/scratch/7f0fc0ed844b/source118/unpacked/EpikBlox-Social-Chat-61/native-desktop/build/preview/engine':'native-desktop/build/preview/engine',out='stage119/performance';await fs.mkdir(out,{recursive:true});
const manifest=JSON.parse(await fs.readFile(root+'/manifest.json')),game=patchGameplayLab97(await fs.readFile(root+'/game.js','utf8'),{mode:'baseline'}),html=(await fs.readFile(root+'/app-game.html','utf8')).replace('data-game="crossroads"','data-game="terrian-test"');
const errors=[],misses=[],requests=[],checks=[];const SITE='https://epikblox-website.justusguy421.workers.dev';
const user={loggedIn:true,playerId:0,username:'Local gameplay fixture',data:{}};
const browser=await chromium.launch({executablePath:'/tmp/epik118-chromium/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--single-process','--no-zygote','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-gpu-sandbox','--autoplay-policy=no-user-gesture-required']});
const context=await browser.newContext({viewport:{width:1280,height:800}}),page=await context.newPage();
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
 const performanceReport=await page.evaluate(()=>{
 const r=g.renderer,gl=r.getContext(),samples=[],pixel=new Uint8Array(4);g.graphics.setMode(2);r.setSize(640,400,false);g.camera.aspect=640/400;g.camera.updateProjectionMatrix();
 for(let i=0;i<23;i++){const start=performance.now();r.render(g.scene,g.camera);gl.finish();gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);if(i>=3)samples.push(performance.now()-start);}
 samples.sort((a,b)=>a-b);return {width:640,height:400,graphicsLevel:2,medianMs:samples[10],p95Ms:samples[19],drawCalls:r.info.render.calls,triangles:r.info.render.triangles,renderer:gl.getParameter(gl.RENDERER)};});checks.push({name:'Explicit software-GPU approximation with completion fence; not hardware FPS',mode,...performanceReport});
 checks.push(await page.evaluate(()=>({name:'Terrain baseline',triangles:g.terrainSurfaces.reduce((n,m)=>n+(m.geometry.index?m.geometry.index.count:m.geometry.attributes.position.count)/3,0),revision:g.terrainRoot.userData.terrainRevision,renderCalls:g.renderer.info.render.calls})));
 assert.equal(errors.length,0,JSON.stringify(errors));console.log(JSON.stringify({passed:checks.length,errors,misses}));
}finally{await fs.writeFile('qa/terrain119/performance-'+mode+'.json',JSON.stringify({environment:'Linux Chromium with SwiftShader; isolated offline fixture, not multiplayer or Windows validation',checks,errors,misses,requestCount:requests.length},null,2));await browser.close();}
