import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {ObjectId} from 'mongodb';
import {renderBuildPage} from '../src/build-page.js';
import {handleBuild} from '../src/build.js';
import {newBuildWorld} from '../src/build-model.js';
import {memoryDatabase} from './helpers/memory-database.js';
import {mountBuildDashboard} from '../epikblox-blank/public/build/dashboard.js';
import {createClassicHUD} from '../epikblox-blank/public/classic-hud.js';

function browser(t,html){
 const dom=new JSDOM(html,{url:'https://epik.test/build'}),names=['document','fetch','navigator','matchMedia','addEventListener','removeEventListener'],previous=Object.fromEntries(names.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 const values={document:dom.window.document,navigator:dom.window.navigator,matchMedia:()=>({matches:false}),addEventListener:dom.window.addEventListener.bind(dom.window),removeEventListener:dom.window.removeEventListener.bind(dom.window)};
 for(const [key,value] of Object.entries(values))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
 dom.cleanup=()=>{dom.window.close();for(const key of names){if(previous[key])Object.defineProperty(globalThis,key,previous[key]);else delete globalThis[key];}};return dom;
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('Build dashboard accepts an invitation through the real API, shows the shared game and renders names as text',async t=>{
 const dom=browser(t,renderBuildPage()),id=crypto.randomUUID(),owner={_id:new ObjectId(),playerId:4,username:'Bustus',usernameKey:'bustus'},editor={_id:new ObjectId(),playerId:50,username:'Example',usernameKey:'example'},name='<img src=x onerror=alert(1)>';
 const db=memoryDatabase({users:[owner,editor],privateBuildGames:[{_id:'4:'+id,id,name,owner:4,collaborators:[],world:newBuildWorld(),revision:1}]});
 const request=(path,body)=>new Request('https://epik.test'+path,{method:body?'POST':'GET',headers:{Origin:'https://epik.test','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
 await handleBuild(request('/api/build/invite',{gameId:id,username:'Example'}),{},async()=>owner,(_,cb)=>cb(db));
 globalThis.fetch=(url,options={})=>handleBuild(new Request('https://epik.test'+url,{...options,headers:{Origin:'https://epik.test',...options.headers}}),{},async()=>editor,(_,cb)=>cb(db));
 const host=document.getElementById('build-dashboard'),dashboard=mountBuildDashboard(host);t.after(()=>{dashboard.destroy();dom.cleanup();});await tick();await tick();
 assert.match(host.textContent,/Bustus invited you/);assert.equal(host.querySelector('img'),null);
 await [...host.querySelectorAll('button')].find(b=>b.textContent==='Accept').onclick();
 assert.match(host.textContent,/Editing access granted/);assert.ok([...host.querySelectorAll('a')].some(a=>a.href==='https://epik.test/build?game='+id));assert.equal(document.getElementById('create-game-panel').hidden,true);
});
test('Build uses the real inventory touch selection, keyboard shortcuts and minimize/search behavior',async t=>{
 const dom=browser(t,'<!doctype html><html><head></head><body></body></html>'),equipped=[];
 const hud=createClassicHUD({allowedTools:[1,2,3,4,5,6],customTools:['Move','Scale','Build','Copy','Delete','Walk'].map(name=>({name,icon:'/assets/2008/GameTool.png'})),equip:slot=>equipped.push(slot),reset:()=>{},resetInput:()=>{}});t.after(()=>{hud.destroy();dom.cleanup();});
 dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'3',code:'Digit3'}));assert.deepEqual(equipped,[3]);
 const copy=document.querySelector('[data-slot="4"]'),touch=new dom.window.Event('pointerdown',{bubbles:true,cancelable:true});Object.defineProperty(touch,'pointerType',{value:'touch'});copy.dispatchEvent(touch);assert.equal(equipped.at(-1),4);
 document.getElementById('inventory-toggle').click();assert.equal(document.getElementById('classic-inventory').dataset.open,'true');assert.equal(document.getElementById('inventory-toggle').getAttribute('aria-label'),'Minimize backpack');
 document.getElementById('inventory-toggle').click();assert.equal(document.getElementById('classic-inventory').dataset.open,'false');assert.equal(document.getElementById('classic-tools').querySelectorAll('button').length,6);
 hud.status({equipped:0,epikColaAllowed:true,health:100});assert.equal(document.getElementById('classic-tools').querySelectorAll('button').length,6);assert.equal(copy.getAttribute('aria-pressed'),'true');
 assert.equal(document.getElementById('classic-reset'),null);
 hud.status({health:50,maxHealth:100});assert.equal(document.getElementById('health-fill').style.width,'85px');
 assert.equal(document.getElementById('classic-health').getAttribute('aria-valuenow'),'50');
 hud.status({health:25,maxHealth:100});assert.equal(document.getElementById('health-red').getAttribute('slope'),'1');assert.equal(document.getElementById('health-green').getAttribute('slope'),'0.2');
 hud.status({health:26,maxHealth:100});assert.equal(document.getElementById('health-red').getAttribute('slope'),'0.2');assert.equal(document.getElementById('health-green').getAttribute('slope'),'1');
 // At critical health the original left cap is clipped, not scaled or rounded again.
 hud.status({health:3,maxHealth:100});assert.equal(document.getElementById('health-fill').style.width,'5px');assert.equal(document.getElementById('health-center').getAttribute('visibility'),'hidden');assert.equal(document.getElementById('health-right').getAttribute('visibility'),'hidden');
 hud.status({health:6,maxHealth:100});assert.equal(document.getElementById('health-center').getAttribute('width'),'3');assert.equal(document.getElementById('health-right').getAttribute('visibility'),'hidden');
 hud.status({health:10,maxHealth:100});assert.equal(document.getElementById('health-center').getAttribute('width'),'3');assert.equal(document.getElementById('health-right').getAttribute('visibility'),'visible');assert.equal(document.getElementById('health-right').getAttribute('x'),'10');
 hud.status({health:0,maxHealth:0});assert.equal(document.getElementById('health-fill').style.width,'170px');assert.equal(document.getElementById('health-red').getAttribute('slope'),'1');assert.equal(document.getElementById('health-green').getAttribute('slope'),'1');
 const healthStyle=dom.window.getComputedStyle(document.getElementById('classic-health'));assert.equal(healthStyle.width,'170px');assert.equal(healthStyle.height,'15px');assert.equal(healthStyle.left,'50%');

 hud.status({dead:true,health:0});const count=equipped.length;
 dom.window.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'3',code:'Digit3'}));assert.equal(equipped.length,count);
 assert.equal(copy.disabled,true);hud.status({dead:false,health:100});assert.equal(copy.disabled,false);
});
