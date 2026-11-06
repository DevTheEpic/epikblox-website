import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {createClassicHUD} from '../reference/ui-before68/classic-hud.js';
import {createClassicSettings} from '../reference/ui-before68/classic-settings.js';
import {createSafeChat} from '../epikblox-blank/public/safechat.js';
import {registerGameRuntime} from '../epikblox-blank/public/gameplay-72.js?v=72';
import {patchGameClient73} from '../src/game-client-73.js';
import {patchGameClient72} from '../src/game-client-72.js';
import {patchGameLighting} from '../src/game-lighting.js';
import {patchGamePhysics} from '../src/game-physics.js';

async function setup(t,{connected=true,runtime=true}={}){
 const dom=new JSDOM('<html><head></head><body></body></html>',{url:'https://epik.test/play/test/',pretendToBeVisual:true}),win=dom.window,doc=win.document;
 win.matchMedia=()=>({matches:false});
 const values={window:win,document:doc,navigator:win.navigator,matchMedia:win.matchMedia,addEventListener:win.addEventListener.bind(win),removeEventListener:win.removeEventListener.bind(win)},previous=new Map(Object.keys(values).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const [key,value] of Object.entries(values))Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});
 const services={},sent=[],commands=[],socket=new win.EventTarget();socket.readyState=connected?1:0;socket.send=raw=>sent.push(JSON.parse(raw));
 const hud=createClassicHUD({equip(){},resetInput(){},playerName:'Me',gameId:'crossroads',settings:createClassicSettings({storage:win.localStorage}),fetcher:async()=>Response.json({items:[]}),services});
 // The bounded production adapter exposes this existing widget API.
 hud.showConsole=services.console;
 if(runtime)registerGameRuntime({hud,dispose(){}},doc);
 const chat=await createSafeChat({camera:null,getSocket:()=>socket,getSelfId:()=> 'me',getActor:()=>null,resetInput(){},runCommand:text=>{commands.push(text);return false;},fetcher:async()=>Response.json([]),createBubbles:()=>({clear(){},update(){},add(){},render(){},dispose(){}})});
 const input=doc.getElementById('epik-chat-input'),form=doc.getElementById('epik-chat-compose');
 function type(text){input.value=text;input.dispatchEvent(new win.Event('input'));}
 function send(text){type(text);form.dispatchEvent(new win.Event('submit',{bubbles:true,cancelable:true}));}
 t.after(()=>{chat.dispose();hud.destroy();dom.window.close();for(const [key,value] of previous)if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];});
 return{doc,win,hud,input,send,type,sent,commands,socket};
}

test('/console opens the existing developer console locally, clears its draft and preserves F9',async t=>{
 const f=await setup(t);f.send('  /CoNsOlE  ');
 assert.equal(f.doc.getElementById('classic-menu-dialog').dataset.page,'console');assert.match(f.doc.getElementById('classic-console-log').textContent,/client console ready/);
 assert.equal(f.input.value,'');assert.deepEqual(f.sent,[]);assert.deepEqual(f.commands,[]);
 f.hud.menu.close();f.win.dispatchEvent(new f.win.KeyboardEvent('keydown',{key:'F9',cancelable:true}));assert.equal(f.hud.menu.open,true);
 f.send('/console');assert.equal(f.doc.querySelectorAll('#classic-console-log').length,1);
});

test('/console works while disconnected and while another chat awaits acknowledgement',async t=>{
 const f=await setup(t,{connected:false});f.type('/console');assert.equal(f.doc.getElementById('epik-chat-submit').disabled,false);f.send('/console');assert.equal(f.hud.menu.open,true);assert.deepEqual(f.sent,[]);
 f.hud.menu.close();f.socket.readyState=1;f.send('Hello everyone');assert.equal(f.sent[0].text,'Hello everyone');
 f.send('/console');assert.equal(f.hud.menu.open,true);assert.equal(f.sent.length,1);
 f.socket.dispatchEvent(new f.win.MessageEvent('message',{data:JSON.stringify({type:'chat',id:'me',name:'Me',text:'Hello everyone'})}));
 assert.match(f.doc.getElementById('epik-chat-log').textContent,/Hello everyone/);assert.doesNotMatch(f.doc.getElementById('epik-chat-log').textContent,/console/);
});

test('ordinary messages still go through the chat transport; unavailable console keeps the draft local',async t=>{
 const f=await setup(t,{runtime:false});f.send('/console');assert.deepEqual(f.sent,[]);assert.equal(f.input.value,'/console');assert.match(f.doc.getElementById('epik-chat-status').textContent,/still loading/);
 f.send('/console something');assert.deepEqual(f.sent,[{type:'chat',text:'/console something'}]);assert.deepEqual(f.commands,['/console something']);
});

test('production adapter preserves previous updates, exposes the console and removes game font remnants',async()=>{
 const raw=await fs.readFile(new URL('../qa/base/game.js',import.meta.url),'utf8'),previous=patchGameClient72(patchGamePhysics(patchGameLighting(raw).source).source).source;
 const out=patchGameClient73(previous);assert.equal(out.consoleReady,true);assert.ok(out.fontReplacements>=5);assert.doesNotMatch(out.source,/EpikFont|Comic Sans|url\('\/font.ttf'\)/i);
 assert.match(out.source,/showConsole:[\w$]+\.showConsole/);assert.ok(out.source.includes('/safechat.js?v=73'));assert.ok(out.source.includes('__epikRuntime72'));
 assert.equal(patchGameClient73(out.source).source,out.source);assert.throws(()=>patchGameClient73(previous.replace(/,notify:([\w$]+)\.notify,log:\1\.log/,',unknown:$1.notify,log:$1.log')),/signature/);
 const {transform}=await import('esbuild');await transform(out.source,{loader:'js'});
});
