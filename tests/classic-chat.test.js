import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import * as T from 'three';
import {createChatBubbles} from '../epikblox-blank/public/chat-bubbles.js';
import {createSafeChat} from '../epikblox-blank/public/safechat.js';
import {createGameConnection} from '../epikblox-blank/public/game-connection.js';
import {handleChat} from '../multiplayer-server/chat.js';
import {handleSafeChat} from '../multiplayer-server/safechat.js';
const tree=JSON.parse(await readFile(new URL('../epikblox-blank/public/safechat.json',import.meta.url)));
const tick=()=>new Promise(r=>setImmediate(r));
function browser(t){const dom=new JSDOM('<!doctype html><canvas tabindex="0"></canvas>',{url:'https://epik.test/play/crossroads'});const old=Object.getOwnPropertyDescriptor(globalThis,'document');globalThis.document=dom.window.document;dom.window.matchMedia=()=>({matches:false});t.after(()=>{dom.window.close();if(old)Object.defineProperty(globalThis,'document',old);else delete globalThis.document;});return {doc:dom.window.document,win:dom.window};}
function fakeServer(){let native;const player={id:'me',name:'Me'},sent=[];class Socket{constructor(){native=this;}send(text){const data=JSON.parse(text);sent.push(data);const send=data=>queueMicrotask(()=>native.onmessage?.({data:JSON.stringify(data)}));if(data.type==='chat')handleChat(player,data,send,send);else if(data.type==='safechat')handleSafeChat(player,data,send);}close(){}}
 const connection=createGameConnection('wss://epik.test',{WebSocketClass:Socket});native.onopen();return{connection,sent,native,player};}
async function chatSetup(t){const env=browser(t),network=fakeServer();t.after(()=>network.connection.close());const camera=new T.PerspectiveCamera(65,1,.1,1000);camera.position.set(0,5,10);camera.lookAt(0,3,0);const actor={headPoint:new T.Vector3(0,3,0),root:new T.Group()};let blocked=false,resets=0;
 t.mock.method(env.win.HTMLCanvasElement.prototype,'getContext',()=>({measureText:s=>({width:s.length*8}),setTransform(){},fillText(){},drawImage(){},save(){},restore(){},translate(){},scale(){},beginPath(){},roundRect(){},fill(){},stroke(){},moveTo(){},lineTo(){}}));
 let actorReady=true;const chat=await createSafeChat({createBubbles:options=>createChatBubbles({...options,loadImage:async()=>({})}),camera,getSocket:()=>network.connection,getSelfId:()=>network.player.id,getActor:()=>actorReady?actor:null,resetInput:()=>resets++,blocked:()=>blocked,fetcher:async()=>Response.json(tree)});t.after(()=>chat.dispose());return{...env,...network,chat,setActorReady:v=>actorReady=v,setBlocked:v=>blocked=v,get resets(){return resets;}};}
test('classic typed chat uses the actual transport and server filter, receives during MENU, and preserves user text',async t=>{
 const state=await chatSetup(t),{doc,win,chat,native,sent}=state;const canvas=doc.querySelector('canvas');canvas.dispatchEvent(new win.KeyboardEvent('keydown',{key:'/',bubbles:true,cancelable:true}));const input=doc.getElementById('epik-chat-input');assert.equal(doc.activeElement,input);assert(state.resets>0);
 input.value='<b>Hello</b>';input.dispatchEvent(new win.Event('input'));doc.getElementById('epik-chat-compose').dispatchEvent(new win.Event('submit',{cancelable:true,bubbles:true}));await tick();assert.equal(sent[0].text,'<b>Hello</b>');assert.equal(input.value,'');assert.match(doc.getElementById('epik-chat-log').textContent,/\[Me\]: <b>Hello<\/b>/);assert.equal(doc.querySelector('#epik-chat-log b'),null);chat.update();chat.render({render(scene){assert.equal(scene.children.length,1);}});assert.equal(doc.querySelectorAll('.epik-chat-bubble').length,0,'moving bubbles are in the rendered frame, never a cached DOM layer');
 state.setBlocked(true);chat.update();native.onmessage({data:JSON.stringify({type:'chat',id:'other',name:'Other',text:'Still here'})});assert.match(doc.getElementById('epik-chat-log').textContent,/Still here/);assert.notEqual(doc.activeElement,input);
 native.onmessage({data:'not json'});native.onmessage({data:JSON.stringify({type:'safechat',id:'other',name:'Other',phrase:'invalid'})});assert.equal(doc.getElementById('epik-chat-log').children.length,2);
 doc.getElementById('epik-chat-minimize').click();assert.equal(doc.getElementById('epik-chat').dataset.minimized,'true');state.setBlocked(false);chat.focus();assert.equal(doc.getElementById('epik-chat').dataset.minimized,'false');
});
test('Super Safe Chat cascades with keyboard and sends a server-approved phrase',async t=>{
 const {doc,win,sent,chat}=await chatSetup(t);doc.getElementById('epik-chat-toggle').click();assert.equal(doc.getElementById('epik-safe-menu').hidden,false);const more=doc.querySelector('.epik-chat-open');more.click();assert.equal(doc.querySelectorAll('.epik-safe-column').length,2);const child=doc.querySelectorAll('.epik-safe-column')[1].querySelector('.epik-chat-send');child.focus();child.dispatchEvent(new win.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));assert.notEqual(doc.activeElement,child);child.click();await tick();assert.equal(sent[0].type,'safechat');assert.equal(doc.getElementById('epik-safe-menu').hidden,true);assert(doc.getElementById('epik-chat-log').textContent.includes(child.textContent));chat.update();
});
test('HTTPS dispatches both gameplay packets and removable chat listeners with the same connection identity',async t=>{
 let calls=0;const packets=[];const fetcher=async(_url,options)=>{const body=JSON.parse(options.body);if(body.close)return Response.json({});calls++;if(body.join)return Response.json({id:'test',messages:[JSON.stringify({type:'welcome'})]});return Response.json({messages:[JSON.stringify({type:'chat',id:'other',name:'Other',text:'HTTPS chat'})],closed:{code:1000,reason:'test complete'}});};
 const connection=createGameConnection('wss://epik.test',{httpOnly:true,fetcher});t.after(()=>connection.close());let resolve;const done=new Promise(r=>resolve=r);connection.onopen=()=>connection.send(JSON.stringify({type:'join'}));connection.onmessage=e=>packets.push(JSON.parse(e.data).type);const heard=[];const listener=e=>{assert.equal(e.currentTarget,connection);heard.push(JSON.parse(e.data).type);};connection.addEventListener('message',listener);connection.onclose=resolve;await done;assert.deepEqual(packets,['welcome','chat']);assert.deepEqual(heard,packets);assert.equal(calls,2);connection.removeEventListener('message',listener);
});

test('chat stays in its taller scroll area for the entire session and caps history at 200 messages',async t=>{
 let now=1000;t.mock.method(performance,'now',()=>now);const {doc,win,chat,native}=await chatSetup(t);
 const skin=doc.createElement('style');skin.textContent=await readFile(new URL('../epikblox-blank/public/classic-chat.css',import.meta.url),'utf8');doc.head.append(skin);
 const receive=text=>native.onmessage({data:JSON.stringify({type:'chat',id:'other',name:'Other',text})});receive('A'.repeat(160));now+=60000;chat.update();
 const log=doc.getElementById('epik-chat-log');assert.equal(log.children.length,1);assert.equal(log.querySelector('[data-faded=true]'),null);assert.equal(win.getComputedStyle(doc.getElementById('epik-chat-history')).overflow,'hidden');assert.equal(win.getComputedStyle(log).overflowY,'auto');assert.equal(win.getComputedStyle(log.firstChild).overflowWrap,'anywhere');
 assert.equal(win.getComputedStyle(doc.getElementById('epik-chat-history')).height,'168px');assert.equal(win.getComputedStyle(log).position,'absolute');
 for(let i=0;i<205;i++)receive('message '+i);assert.equal(log.children.length,200);assert(log.textContent.startsWith('[Other]: message 5'));now+=3600000;chat.update();assert.equal(log.children.length,200);assert.equal(doc.querySelectorAll('.epik-chat-bubble').length,0,'overhead speech still expires');
});
test('chat from an avatar still loading is retained and scrolling or minimizing does not lose the reading position',async t=>{
 const s=await chatSetup(t),{doc,win,native}=s,log=doc.getElementById('epik-chat-log'),receive=text=>native.onmessage({data:JSON.stringify({type:'chat',id:'loading',name:'LoadingPlayer',text})});
 s.setActorReady(false);receive('Visible before avatar loads');assert(log.textContent.includes('[LoadingPlayer]: Visible before avatar loads'));assert.equal(doc.querySelectorAll('.epik-chat-bubble').length,0);
 Object.defineProperties(log,{scrollHeight:{get:()=>log.children.length*30},clientHeight:{value:168}});
 for(let i=0;i<10;i++)receive('Message '+i);log.scrollTop=30;log.dispatchEvent(new win.Event('scroll'));receive('Do not jump to bottom');assert.equal(log.scrollTop,30);
 doc.getElementById('epik-chat-minimize').click();receive('While minimized');doc.getElementById('epik-chat-minimize').click();assert.equal(log.scrollTop,30);assert(log.textContent.includes('While minimized'));
 log.scrollTop=log.scrollHeight;log.dispatchEvent(new win.Event('scroll'));receive('Follow newest');assert.equal(log.scrollTop,log.scrollHeight);
 assert.equal(s.resets,0,'history buttons must not clear movement');
});

test('chat shows usernames without role tags for owners and co-owners',async t=>{
 const {doc,native}=await chatSetup(t);
 for(const name of ['Bustus','kaynem12'])native.onmessage({data:JSON.stringify({type:'chat',id:'other',name,text:'Hello'})});
 const lines=[...doc.getElementById('epik-chat-log').children];assert.deepEqual(lines.map(line=>line.textContent),['[Bustus]: Hello','[kaynem12]: Hello']);assert(lines.every(line=>line.children.length===2));
});

test('idle chat and a closed Safe Chat menu do not continuously invalidate recorded HUD snapshots',async t=>{
 let now=1000;t.mock.method(performance,'now',()=>now);const {doc,win,chat}=await chatSetup(t);await tick();const changes=[];const observer=new win.MutationObserver(batch=>changes.push(...batch));observer.observe(doc.body,{subtree:true,attributes:true,childList:true});
 for(let i=0;i<120;i++){now+=250;chat.update();doc.querySelector('canvas').dispatchEvent(new win.Event('pointerdown',{bubbles:true}));}await tick();observer.disconnect();assert.equal(changes.length,0);
});
test('history artwork excludes its transparent sheet padding and clips text and scrollbar to the panel',async()=>{
 const css=await readFile(new URL('../epikblox-blank/public/classic-chat.css',import.meta.url),'utf8');
 const size=css.match(/left top\/([\d.]+)% ([\d.]+)%/);assert(size);
 assert(Math.abs(785/1024*Number(size[1])-100)<.01);assert(Math.abs(311/512*Number(size[2])-100)<.01);
 assert.match(css,/contain:layout paint/);assert.match(css,/#epik-chat-log\{[^}]*inset:2px/);
});
