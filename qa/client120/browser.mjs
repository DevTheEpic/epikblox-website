// Isolated Linux Chromium/software-GPU approximation. The QA-only adapter disables
// multiplayer; this is not evidence of Windows WebView2 or two-client gameplay.
import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';
import {chromium} from '/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
import {patchGameplayLab97} from '../../src/game-feel97.js';
const root=path.resolve('native-desktop/build/preview/engine'),out='stage120/browser';await fs.mkdir(out,{recursive:true});
const manifest=JSON.parse(await fs.readFile(root+'/manifest.json')),game=patchGameplayLab97(await fs.readFile(root+'/game.js','utf8'),{mode:'baseline'}),html=await fs.readFile(root+'/app-game.html','utf8');
const errors=[],misses=[],requests=[],checks=[];const SITE='https://epikblox-website.justusguy421.workers.dev';
const user={loggedIn:true,playerId:0,username:'Local gameplay fixture',data:{}};
const browser=await chromium.launch({executablePath:'/tmp/epik118-chromium/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--single-process','--no-zygote','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-gpu-sandbox','--autoplay-policy=no-user-gesture-required']});
const context=await browser.newContext({viewport:{width:1280,height:800}}),page=await context.newPage();
page.on('pageerror',e=>errors.push(e.message));page.on('requestfailed',r=>misses.push({url:r.url(),error:r.failure()?.errorText}));
await page.addInitScript(({user})=>{window.epikAppAccountReady=Promise.resolve(true);window.__fixtureUser=user;document.addEventListener('DOMContentLoaded',()=>document.documentElement.dataset.epikApp='desktop');let full=true;const subs=new Set();window.epikFullscreen={state:async()=>full,toggle:async()=>{full=!full;for(const f of subs)f(full);return full;},subscribe:f=>{subs.add(f);return()=>subs.delete(f);}};window.__fullscreenF11Fixture=()=>window.epikFullscreen.toggle();},{user});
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
 const state=await page.evaluate(()=>({canvas:!!g.canvas,renderer:g.renderer.capabilities.isWebGL2,actor:!!g.local.root,parts:g.scene.children.length,hud:!!document.getElementById('classic-hud'),menu:!!document.getElementById('classic-menu-button'),position:g.mine.body.translation(),buttons:[...document.querySelectorAll('button')].map(b=>({id:b.id,text:b.textContent,aria:b.getAttribute('aria-label')})).slice(0,35)}));
 assert(state.canvas&&state.actor&&state.menu);checks.push({name:'Preserved runtime and actual Crossroads map render',...state});
 await page.screenshot({path:out+'/gameplay.png'});
 await page.evaluate(()=>{g.lab97.stop();g.graphics.setMode(2);g.renderer.setPixelRatio(.25);g.renderer.setSize(1280,800,false);g.savedRender=g.renderer.render;g.renderer.render=()=>{};});
 const before=await page.evaluate(()=>g.mine.body.translation());await page.keyboard.down('w');
 await page.evaluate(()=>{for(let i=0;i<30;i++)g.lab97.advance(1000/60)});await page.keyboard.up('w');
 const moved=await page.evaluate(()=>g.mine.body.translation());assert(Math.hypot(moved.x-before.x,moved.z-before.z)>2);checks.push({name:'Keyboard movement',before,moved});
 await page.evaluate(()=>{for(let i=0;i<30;i++)g.lab97.advance(1000/60)});const stopped=await page.evaluate(()=>g.mine.body.translation());assert(Math.hypot(stopped.x-moved.x,stopped.z-moved.z)<.25);checks.push({name:'Release stops ground movement',stopped});
 await page.keyboard.press('Space');await page.evaluate(()=>{for(let i=0;i<10;i++)g.lab97.advance(1000/60)});const jump=await page.evaluate(()=>({position:g.mine.body.translation(),grounded:g.mine.grounded}));assert(jump.position.y>stopped.y+1);checks.push({name:'Jump takeoff',...jump});
 await page.evaluate(()=>{for(let i=0;i<90;i++)g.lab97.advance(1000/60)});
 const azimuth=await page.evaluate(()=>g.controls.getAzimuthalAngle());await page.mouse.move(700,400);await page.mouse.down({button:'right'});await page.mouse.move(950,410,{steps:5});await page.mouse.up({button:'right'});const turned=await page.evaluate(()=>g.controls.getAzimuthalAngle());assert(Math.abs(turned-azimuth)>.05);checks.push({name:'Right-drag camera',azimuth,turned});
 await page.locator('#classic-menu-button').click();await page.waitForTimeout(100);await page.screenshot({path:out+'/menu.png',timeout:120000});
 const menuBefore=await page.evaluate(()=>g.mine.body.translation());await page.keyboard.down('w');await page.evaluate(()=>{for(let i=0;i<30;i++)g.lab97.advance(1000/60)});await page.keyboard.up('w');const menuAfter=await page.evaluate(()=>g.mine.body.translation());assert(Math.hypot(menuAfter.x-menuBefore.x,menuAfter.z-menuBefore.z)<.25);checks.push({name:'Menu blocks movement',before:menuBefore,after:menuAfter});
 await page.getByRole('button',{name:'Settings',exact:true}).click();
 const full=page.locator('[data-epik-fullscreen]');await full.waitFor();await page.waitForFunction(()=>document.querySelector('[data-epik-fullscreen]')?.textContent==='Exit Fullscreen (F11)');assert.equal(await full.getAttribute('aria-pressed'),'true');await full.click();assert.equal(await full.innerText(),'Fullscreen (F11)');await page.evaluate(()=>window.__fullscreenF11Fixture());assert.equal(await full.innerText(),'Exit Fullscreen (F11)');checks.push({name:'Actual game Settings button controls native bridge and follows simulated F11 host event',limitation:'Win32 event and physical window behavior not exercised by Chromium'});await page.screenshot({path:out+'/settings-fullscreen.png'});
 await page.keyboard.press('Escape');
 assert.equal(context.pages().length,1);await page.evaluate(()=>document.getElementById('leave').click());await page.waitForURL('**/games');assert.equal(context.pages().length,1);checks.push({name:'Leave returns in the same page',url:page.url()});
 assert.equal(errors.length,0,JSON.stringify(errors));console.log(JSON.stringify({passed:checks.length,errors,misses}));
}finally{await fs.writeFile('qa/client120/browser-results.json',JSON.stringify({environment:'Linux Chromium with SwiftShader; isolated offline fixture, not multiplayer or Windows validation',checks,errors,misses,requestCount:requests.length},null,2));await browser.close();}
