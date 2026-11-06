import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createClassicHUD} from '../reference/ui-before68/classic-hud.js';
import {createClassicSettings} from '../reference/ui-before68/classic-settings.js';
import {createSafeChat} from '../reference/ui-before68/safechat.js';
import {installGameUI2017} from '../epikblox-blank/public/game-ui-2017.js';
import {createShadowPreference,mountShadowSetting} from '../epikblox-blank/public/global-shadows.js';
import {healthColorTransfer} from '../epikblox-blank/public/core-ui-2017-port.js';
import {registerGameRuntime,setGamePlayers} from '../epikblox-blank/public/gameplay-72.js?v=72';
import {drawBubbleFrame,bubbleLifetime,layoutBubble} from '../epikblox-blank/public/chat-bubbles.js';
const tick=()=>new Promise(resolve=>setImmediate(resolve));

function setup(t,respond){
 const dom=new JSDOM('<html><head></head><body><canvas></canvas></body></html>',{url:'https://epik.test/play/test/',pretendToBeVisual:true}),win=dom.window,doc=win.document;
 win.matchMedia=()=>({matches:false});
 const names=['window','document','navigator','matchMedia','addEventListener','removeEventListener'],previous=new Map(names.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const [key,value] of Object.entries({window:win,document:doc,navigator:win.navigator,matchMedia:win.matchMedia,addEventListener:win.addEventListener.bind(win),removeEventListener:win.removeEventListener.bind(win)}))Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});
 let volume=1,left=0;const equipped=[],writes=[];
 const settings=createClassicSettings({storage:win.localStorage});
 const fetcher=async(url,options)=>{if(options?.method==='POST')writes.push({url,body:JSON.parse(options.body)});return respond?respond(url,options):Response.json({items:[],ok:true});};
 const hud=createClassicHUD({equip:slot=>equipped.push(slot),resetInput:()=>{},playerName:'Me',gameId:'crossroads',settings,fetcher,getVolume:()=>volume,setVolume:n=>volume=n,leave:()=>left++});
 hud.players([{id:'me',playerId:1,name:'Me',kos:2,wipeouts:0},{id:'other',playerId:2,name:'Other',kos:1,wipeouts:1}]);
 const stop=installGameUI2017(doc,{fetcher}),unmount=mountShadowSetting(doc,createShadowPreference(win.localStorage));
 t.after(()=>{stop();unmount();hud.destroy();dom.window.close();for(const [key,value] of previous)if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];});
 const tab=name=>[...doc.querySelectorAll('.epik-menu-tabs button')].find(b=>b.textContent===name);
 return {doc,win,hud,settings,equipped,writes,tab,get volume(){return volume;},get left(){return left;}};
}

test('2017 topbar and five menu tabs preserve settings, shadow control, resume, equip and backpack',async t=>{
 const f=setup(t);await tick();const {doc,hud,tab}=f;
 assert.equal(doc.getElementById('inventory-toggle').parentElement.id,'classic-menu-dock');
 doc.getElementById('classic-menu-button').click();await tick();assert.deepEqual([...doc.querySelectorAll('.epik-menu-tabs span')].map(n=>n.textContent),['Players','Settings','Report','Help','Record']);assert.match(doc.getElementById('epik-menu-players').textContent,/Other/);
 tab('Settings').click();await tick();assert.equal(doc.getElementById('classic-menu-dialog').dataset.page,'settings');
 const volume=doc.getElementById('classic-volume');volume.value='35';volume.dispatchEvent(new f.win.Event('input'));assert.equal(f.volume,.35);
 assert.equal(doc.querySelectorAll('#classic-global-shadows').length,1);
 tab('Help').click();await tick();assert.match(doc.querySelector('.epik-menu-content').textContent,/Move/);
 tab('Players').click();await tick();assert.match(doc.getElementById('epik-menu-players').textContent,/Other/);
 const resume=[...doc.querySelectorAll('.epik-menu-footer button')].find(b=>b.textContent.includes('Resume Game'));resume.click();await tick();assert.equal(hud.menu.open,false);
 doc.getElementById('inventory-toggle').click();assert.equal(doc.getElementById('classic-inventory').dataset.open,'true');assert.equal(doc.getElementById('inventory-toggle').firstElementChild.tagName,'IMG');
 doc.querySelector('#classic-tools [data-slot="2"]').click();assert.deepEqual(f.equipped,[2]);assert.equal(hud.slot,2);
});

test('opening Help first still provides functional menu navigation and the existing leave confirmation',async t=>{
 const f=setup(t);f.hud.menu.showPage('help');await tick();f.tab('Settings').click();await tick();assert.equal(f.doc.getElementById('classic-menu-dialog').dataset.page,'settings');
 const leave=[...f.doc.querySelectorAll('.epik-menu-footer button')].find(b=>b.textContent.includes('Leave Game'));leave.click();await tick();assert.equal(f.left,0);assert.equal(f.doc.getElementById('classic-menu-dialog').dataset.page,'leave');
 [...f.doc.querySelectorAll('#classic-menu-dialog button')].find(b=>b.textContent==='Leave').click();assert.equal(f.left,1);
});

test('report tab submits through the original report form without replacing its action',async t=>{
 const f=setup(t);f.doc.getElementById('classic-menu-button').click();await tick();f.tab('Report').click();await tick();
 const form=f.doc.querySelector('#classic-menu-dialog form');assert.ok(form);form.querySelector('textarea').value='Preview test report';form.dispatchEvent(new f.win.Event('submit',{bubbles:true,cancelable:true}));await tick();
 assert.equal(f.writes[0].url,'/api/player-reports');assert.equal(f.writes[0].body.playerId,2);
});

test('2017 chat keeps the original input, transport and safe-chat controls',async t=>{
 const f=setup(t),sent=[],socket=new f.win.EventTarget();socket.readyState=1;socket.send=payload=>sent.push(JSON.parse(payload));
 const chat=await createSafeChat({camera:null,getSocket:()=>socket,getSelfId:()=> 'me',getActor:()=>null,resetInput:()=>{},fetcher:async()=>Response.json([{id:'hello',text:'Hello!',children:[]}]),createBubbles:()=>({clear(){},update(){},add(){},render(){},dispose(){}})});t.after(()=>chat.dispose());await tick();
 const input=f.doc.getElementById('epik-chat-input'),form=f.doc.getElementById('epik-chat-compose');assert.equal(f.doc.querySelector('.epik-chat-channel').textContent,'All');
 f.doc.getElementById('epik-chat-topbar').click();assert.equal(f.doc.documentElement.dataset.epikChatHidden,'true');f.doc.querySelector('canvas').dispatchEvent(new f.win.KeyboardEvent('keydown',{key:'/',bubbles:true,cancelable:true}));assert.equal(f.doc.documentElement.dataset.epikChatHidden,'false');assert.equal(f.doc.activeElement,input);
 input.value='Hello everyone';input.dispatchEvent(new f.win.Event('input'));form.dispatchEvent(new f.win.Event('submit',{cancelable:true,bubbles:true}));assert.equal(sent[0].type,'chat');assert.equal(sent[0].text,'Hello everyone');assert.equal(f.doc.getElementById('epik-chat-input'),input);
 const event=new f.win.MessageEvent('message',{data:JSON.stringify({type:'chat',id:'other',name:'Other',text:'Hello!'})});socket.dispatchEvent(event);assert.match(f.doc.getElementById('epik-chat-log').textContent,/Other.*Hello!/);
 f.doc.getElementById('epik-chat-toggle').click();assert.equal(f.doc.getElementById('epik-safe-menu').hidden,false);
});

test('source-port health interpolation has exact red, yellow and green samples',()=>{
 assert.deepEqual(healthColorTransfer(.1),[255,28,0]);assert.deepEqual(healthColorTransfer(.5),[250,235,0]);assert.deepEqual(healthColorTransfer(.8),[27,252,107]);
 assert.deepEqual(healthColorTransfer(0),[255,28,0]);assert.deepEqual(healthColorTransfer(1),[27,252,107]);
 const middle=healthColorTransfer(.65);assert.ok(middle[0]>27&&middle[0]<250);assert.ok(middle[2]>0&&middle[2]<107);
});

test('2017 bubbles use the original nine-slice bounds and lifetime without stretching corners',()=>{
 const calls=[],image={width:20,height:20};drawBubbleFrame({drawImage(...args){calls.push(args);}},image,0,0,200,34);
 assert.equal(calls.length,9);for(const [,sx,sy,sw,sh,, ,dw,dh] of calls){assert.ok(sx+sw<=20&&sy+sh<=20);assert.ok(dw>0&&dh>0);}
 assert.deepEqual(calls[0].slice(1),[0,0,5,5,0,0,5,5]);assert.equal(bubbleLifetime('a'.repeat(75),true),15000);assert.equal(bubbleLifetime('a'.repeat(75),false),20000);
 const layout=layoutBubble('A long message that should fit in its frame',text=>text.length*12,150);assert.ok(layout.width<=150);assert.equal(layout.height,layout.lines.length*34);
});

test('hidden-chat unread badge clears on reopening and all source icons load locally',async t=>{
 const f=setup(t),socket=new f.win.EventTarget();socket.readyState=1;socket.send=()=>{};
 const chat=await createSafeChat({camera:null,getSocket:()=>socket,getSelfId:()=> 'me',getActor:()=>null,resetInput:()=>{},fetcher:async()=>Response.json([]),createBubbles:()=>({clear(){},update(){},add(){},render(){},dispose(){}})});t.after(()=>chat.dispose());await tick();
 f.doc.getElementById('epik-chat-topbar').click();socket.dispatchEvent(new f.win.MessageEvent('message',{data:JSON.stringify({type:'chat',id:'other',name:'Other',text:'Hello!'})}));await tick();
 const badge=f.doc.querySelector('.epik-chat-counter');assert.equal(badge.hidden,false);assert.equal(badge.textContent,'1');f.doc.getElementById('epik-chat-topbar').click();await tick();assert.equal(badge.hidden,true);
 f.doc.getElementById('classic-menu-button').click();await tick();assert.equal(f.doc.getElementById('epik-chat').inert,true);
 const {existsSync}=await import('node:fs');for(const img of f.doc.querySelectorAll('img[src^="/assets/ui-2017/"]'))assert.ok(existsSync(new URL('../dist'+img.getAttribute('src'),import.meta.url)));
});


test('friend request uses roster IDs and the current relationship; duplicate clicks do not send twice',async t=>{
 const f=setup(t,(url,options)=>Response.json(options?.method==='POST'?{relationship:'outgoing'}:url.includes('?')?{relationship:'none',self:false}:{items:[]}));
 setGamePlayers([{id:'me',playerId:1,name:'Me'},{id:'other',playerId:2,name:'Other'}],f.doc);
 f.doc.getElementById('classic-menu-button').click();await tick();
 const button=f.doc.querySelector('.epik-friend-button');assert.equal(button.textContent,'Add Friend');button.click();button.click();await tick();await tick();
 assert.deepEqual(f.writes,[{url:'/api/friends',body:{playerId:2,action:'request'}}]);
 assert.equal(f.doc.querySelector('.epik-friend-button').textContent,'Request Sent');assert.equal(f.doc.querySelector('.epik-friend-button').disabled,true);
});
test('incoming request is accepted using the fresh request token',async t=>{
 const f=setup(t,(url,options)=>Response.json(options?.method==='POST'?{relationship:'friends'}:url.includes('?')?{relationship:'incoming',requestId:'fresh'}:{items:[{player:{playerId:2},relationship:'incoming',requestId:'old'}]}));
 setGamePlayers([{id:'other',playerId:2,name:'Other'}],f.doc);f.hud.menu.showPage('main');await tick();await tick();
 const button=f.doc.querySelector('.epik-friend-button');assert.equal(button.textContent,'Accept Friend');button.click();await tick();await tick();
 assert.deepEqual(f.writes[0].body,{playerId:2,action:'accept',requestId:'fresh'});assert.equal(f.doc.querySelector('.epik-friend-button').textContent,'Friends');
});
test('reset is disabled before joining and requires explicit confirmation before the runtime action',async t=>{
 const f=setup(t);f.hud.menu.showPage('main');await tick();assert.equal(f.doc.querySelector('.epik-reset-button').disabled,true);
 let resets=0;registerGameRuntime({hud:f.hud,joined:true,resetPlayer:()=>{resets++;}},f.doc);
 f.doc.querySelector('.epik-reset-button').click();await tick();assert.equal(resets,0);assert.match(f.doc.getElementById('classic-menu-dialog').textContent,/Are you sure/);
 [...f.doc.querySelectorAll('#classic-menu-dialog button')].find(b=>b.textContent==='Cancel').click();await tick();assert.equal(resets,0);
 f.doc.querySelector('.epik-reset-button').click();await tick();[...f.doc.querySelectorAll('#classic-menu-dialog button')].find(b=>b.textContent==='Reset').click();await tick();assert.equal(resets,1);assert.equal(f.hud.menu.open,false);
});
