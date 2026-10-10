import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {JSDOM} from 'jsdom';
import {createClassicHUD} from '../epikblox-blank/public/classic-hud.js';
import {attachMovementInput} from '../epikblox-blank/public/movement-input.js';
import {handleFriends} from '../src/friends.js';
import {handlePlayerReports} from '../src/player-reports.js';
import {memoryDatabase} from './helpers/memory-database.js';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
function browser(t){
 const dom=new JSDOM('<!doctype html><html><head></head><body><canvas></canvas></body></html>',{url:'https://epik.test/play/crossroads'}),names=['window','document','navigator','matchMedia','addEventListener','removeEventListener'],previous=Object.fromEntries(names.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 const values={window:dom.window,document:dom.window.document,navigator:dom.window.navigator,matchMedia:()=>({matches:false}),addEventListener:dom.window.addEventListener.bind(dom.window),removeEventListener:dom.window.removeEventListener.bind(dom.window)};
 for(const [key,value] of Object.entries(values))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
 const clean=[];t.after(()=>{for(const fn of clean.reverse())fn();dom.window.close();for(const key of names){if(previous[key])Object.defineProperty(globalThis,key,previous[key]);else delete globalThis[key];}});
 return {doc:dom.window.document,win:dom.window,clean,press:(key,code=key,target=dom.window.document.querySelector('canvas'))=>{const e=new dom.window.KeyboardEvent('keydown',{key,code,bubbles:true,cancelable:true});target.dispatchEvent(e);return e;}};
}
const action=(root,text)=>[...root.querySelectorAll('button')].find(b=>b.textContent===text);
test('original image bytes are unchanged and every texture is supplied locally',async()=>{
 const base=new URL('../epikblox-blank/public/assets/ui-2013/',import.meta.url),sources=JSON.parse(await readFile(new URL('sources.json',base)));
 for(const item of sources.files){const bytes=await readFile(new URL(item.file,base));assert.equal(createHash('sha256').update(bytes).digest('hex'),item.sha256,item.file);assert.equal(bytes.subarray(1,4).toString(),'PNG');}
 assert(sources.files.some(f=>f.file==='NormalHeader.png'&&f.url.endsWith('94692054')));
 assert(sources.files.some(f=>f.file==='../inventory/loadout.png'&&f.url.endsWith('96536002.png')));
 const css=(await Promise.all(['classic-ui-2013.css','classic-chat.css'].map(file=>readFile(new URL('../epikblox-blank/public/'+file,import.meta.url),'utf8')))).join('\n');
 for(const [,path] of css.matchAll(/url\('([^']+)'\)/g))await readFile(new URL('../epikblox-blank/public'+path,import.meta.url));
});

test('2013 list sorts live scores, preserves text, expands, minimizes, drags and handles Tab',async t=>{
 const {doc,win,clean,press}=browser(t),hud=createClassicHUD({equip:()=>{},resetInput:()=>{},playerName:'Me',fetcher:async()=>Response.json({items:[]})});clean.push(()=>hud.destroy());
 const players=[{id:'self',playerId:1,name:'Me',kos:2,wipeouts:3},{id:'b',playerId:2,name:'Beta',kos:5},{id:'a',playerId:3,name:'Alpha',kos:5},{id:'evil',playerId:4,name:'<img src=x onerror=alert(1)>',kos:0}];hud.players(players);
 assert.deepEqual([...doc.querySelectorAll('.pl-row')].map(n=>n.dataset.id),['a','b','self','evil']);assert.equal(doc.querySelector('.pl-own-name').textContent,'Me');assert.equal(doc.querySelector('.pl-own-score').textContent,'2');assert.equal(doc.querySelector('.pl-row [src=x]'),null);
 const list=doc.getElementById('player-list'),head=doc.querySelector('.pl-header'),bottom=doc.querySelector('.pl-bottom');assert.match(bottom.querySelector('img').src,/PlayerListCollapse.png$/);head.click();assert.equal(list.dataset.expanded,'true');head.click();assert.equal(list.dataset.maximized,'true');
 const right=()=>head.dispatchEvent(new win.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));right();assert.equal(list.dataset.maximized,'false');right();assert.equal(list.dataset.expanded,'false');right();assert.equal(list.dataset.tabified,'true');head.click();assert.equal(list.dataset.tabified,'false');
 bottom.click();assert.equal(list.dataset.minimized,'true');assert.match(bottom.querySelector('img').src,/PlayerListExpand.png$/);assert.equal(doc.querySelector('.pl-scroll').inert,true);assert(press('Tab').defaultPrevented);assert.equal(list.dataset.minimized,'false');assert.equal(list.dataset.maximized,'true');
 const send=(type,y)=>{const e=new win.MouseEvent(type,{clientY:y,button:0,bubbles:true});Object.defineProperty(e,'pointerId',{value:5});bottom.dispatchEvent(e);};send('pointerdown',100);send('pointermove',180);send('pointerup',180);bottom.click();assert.equal(list.dataset.minimized,'false');assert.equal(doc.querySelector('.pl-scroll').style.maxHeight,'80px');assert.match(bottom.querySelector('img').src,/PlayerListCollapse.png$/);
 hud.players([...players,...Array.from({length:40},(_,i)=>({id:'extra'+i,name:'Player'+i,kos:0}))]);assert.equal(doc.querySelectorAll('.pl-row').length,44);
 assert.equal(press('Tab','Tab',head).defaultPrevented,false,'focused interface buttons retain keyboard focus navigation');
});

test('player popup uses the real friendship API, including request, accept and unfriend',async t=>{
 const {doc,clean}=browser(t),me={_id:'me',playerId:1,username:'Me'},other={_id:'other',playerId:2,username:'Other'},db=memoryDatabase({users:[me,other]});
 const api=(url,options={})=>handleFriends(new Request('https://epik.test'+url,{...options,headers:{Origin:'https://epik.test',...options.headers}}),{},async()=>me,(_,fn)=>fn(db));
 const hud=createClassicHUD({equip:()=>{},resetInput:()=>{},playerName:'Me',fetcher:api});clean.push(()=>hud.destroy());hud.players([{id:'me',...me,name:'Me'},{id:'other',...other,name:'Other'}]);await tick();
 const open=async()=>{doc.querySelector('[data-id=other]').click();await tick();await tick();return doc.querySelector('.pl-popup');};
 let popup=await open();await action(popup,'Send Friend Request').onclick();assert.equal(db.rows.friendships[0].status,'pending');
 popup=await open();assert(action(popup,'Revoke Friend Request'));assert.equal(popup.querySelector('a').getAttribute('href'),'/users/2');
 await action(popup,'Revoke Friend Request').onclick();assert.equal(db.rows.friendships.length,0);
 await handleFriends(new Request('https://epik.test/api/friends',{method:'POST',headers:{Origin:'https://epik.test','Content-Type':'application/json'},body:JSON.stringify({playerId:1,action:'request'})}),{},async()=>other,(_,fn)=>fn(db));
 popup=await open();await action(popup,'Accept Friend Request').onclick();assert.equal(db.rows.friendships[0].status,'accepted');
 popup=await open();await action(popup,'UnFriend Player').onclick();assert.equal(db.rows.friendships.length,0);
});

test('MENU blocks game input, retains normal typing, changes volume, confirms leaving and cleans up',async t=>{
 const {doc,win,clean,press}=browser(t),keys=new Set(),equipped=[],canvas=doc.querySelector('canvas');let open=false,jumps=0,volume=1,left=0;
 clean.push(attachMovementInput({target:win,canvas,keys,onJump:()=>jumps++,blocked:()=>open}));
 const hud=createClassicHUD({equip:n=>equipped.push(n),resetInput:()=>keys.clear(),onMenuChange:value=>open=value,getVolume:()=>volume,setVolume:value=>volume=value,leave:()=>left++});clean.push(()=>hud.destroy());
 press('w','KeyW');assert(keys.has('KeyW'));press('Escape');assert(open);assert.equal(keys.size,0);assert.equal(doc.getElementById('classic-hud').dataset.menuOpen,'true');
 press('w','KeyW');press(' ','Space');press('1','Digit1');assert.equal(keys.size,0);assert.equal(jumps,0);assert.equal(equipped.length,0);
 doc.querySelector('[data-slot="1"]').click();assert.equal(equipped.length,0,'a stray tool event while MENU is open cannot equip');
 action(doc,'Game Settings').click();const range=doc.getElementById('classic-volume');range.value='37';range.dispatchEvent(new win.Event('input'));assert.equal(volume,.37);
 press('Escape');action(doc,'Leave Game').click();assert.equal(left,0);action(doc,'Cancel').click();assert.equal(left,0);action(doc,'Leave Game').click();action(doc,'Leave').click();assert.equal(left,1);
 press('Escape');press('Escape');assert.equal(open,false);press('w','KeyW');assert(keys.has('KeyW'));press('2','Digit2');assert.equal(equipped.at(-1),2);
 doc.getElementById('inventory-toggle').click();press('Escape');assert.equal(doc.getElementById('classic-inventory').dataset.open,'false');assert.equal(open,false);
 press('F9');assert(open);assert.equal(doc.getElementById('classic-menu-dialog').dataset.page,'console');press('F9');assert.equal(open,false);
 assert.equal(doc.querySelector('#classic-reset'),null);assert.equal(doc.querySelector('#classic-menu-button text').textContent,'MENU');
});

test('Report Abuse reaches the moderator queue through the actual API and does not auto-ban',async t=>{
 const {doc,win,clean}=browser(t),me={_id:'me',playerId:1,username:'Me'},other={_id:'other',playerId:2,username:'Other'},db=memoryDatabase({users:[me,other]});
 const api=(url,options={})=>(url.startsWith('/api/friends')?handleFriends:handlePlayerReports)(new Request('https://epik.test'+url,{...options,headers:{Origin:'https://epik.test',...options.headers}}),{},async()=>me,(_,fn)=>fn(db));
 const hud=createClassicHUD({equip:()=>{},resetInput:()=>{},playerName:'Me',gameId:'crossroads',fetcher:api});clean.push(()=>hud.destroy());hud.players([{id:'me',...me,name:'Me'},{id:'other',...other,name:'Other'}]);
 doc.getElementById('classic-menu-button').click();action(doc,'Report Abuse').click();doc.getElementById('classic-report-note').value='<b>Evidence</b>';doc.getElementById('classic-report-reason').value='Bullying';
 doc.querySelector('#classic-menu-dialog form').dispatchEvent(new win.Event('submit',{bubbles:true,cancelable:true}));await tick();await tick();
 assert.match(doc.getElementById('classic-menu-dialog').textContent,/has been sent/);assert.equal(db.rows.playerReports[0].reason,'Bullying');assert.equal(db.rows.playerReports[0].gameId,'crossroads');assert.equal(db.rows.users[1].moderation,undefined);
 const admin={playerId:4,username:'Bustus'},response=await handlePlayerReports(new Request('https://epik.test/api/admin/player-reports'),{},async()=>admin,(_,fn)=>fn(db));const queue=await response.json();assert.equal(queue.reports.length,1);assert.equal(queue.reports[0].note,'<b>Evidence</b>');
});
