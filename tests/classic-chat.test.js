import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import * as T from 'three';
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
 const chat=await createSafeChat({camera,getSocket:()=>network.connection,getSelfId:()=>network.player.id,getActor:()=>actor,resetInput:()=>resets++,blocked:()=>blocked,fetcher:async()=>Response.json(tree)});t.after(()=>chat.dispose());return{...env,...network,chat,setBlocked:v=>blocked=v,get resets(){return resets;}};}
test('classic typed chat uses the actual transport and server filter, receives during MENU, and preserves user text',async t=>{
 const state=await chatSetup(t),{doc,win,chat,native,sent}=state;const canvas=doc.querySelector('canvas');canvas.dispatchEvent(new win.KeyboardEvent('keydown',{key:'/',bubbles:true,cancelable:true}));const input=doc.getElementById('epik-chat-input');assert.equal(doc.activeElement,input);assert(state.resets>0);
 input.value='<b>Hello</b>';input.dispatchEvent(new win.Event('input'));doc.getElementById('epik-chat-compose').dispatchEvent(new win.Event('submit',{cancelable:true,bubbles:true}));await tick();assert.equal(sent[0].text,'<b>Hello</b>');assert.equal(input.value,'');assert.match(doc.getElementById('epik-chat-log').textContent,/\[Me\]: <b>Hello<\/b>/);assert.equal(doc.querySelector('#epik-chat-log b'),null);assert.equal(doc.querySelectorAll('.epik-chat-bubble').length,1);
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

test('chat stays visible inside its scroll area until its retention limit and caps the history',async t=>{
 let now=1000;t.mock.method(performance,'now',()=>now);const {doc,win,chat,native}=await chatSetup(t);
 const skin=doc.createElement('style');skin.textContent=await readFile(new URL('../epikblox-blank/public/classic-chat.css',import.meta.url),'utf8');doc.head.append(skin);
 const receive=text=>native.onmessage({data:JSON.stringify({type:'chat',id:'other',name:'Other',text})});receive('A'.repeat(160));now+=60000;chat.update();
 const log=doc.getElementById('epik-chat-log');assert.equal(log.children.length,1);assert.equal(log.querySelector('[data-faded=true]'),null);assert.equal(win.getComputedStyle(doc.getElementById('epik-chat-history')).overflow,'hidden');assert.equal(win.getComputedStyle(log).overflowY,'auto');assert.equal(win.getComputedStyle(log.firstChild).overflowWrap,'anywhere');
 for(let i=0;i<105;i++)receive('message '+i);assert.equal(log.children.length,100);assert(log.textContent.startsWith('[Other]: message 5'));now+=180001;chat.update();assert.equal(log.children.length,0);
});

test('chat shows usernames without role tags for owners and co-owners',async t=>{
 const {doc,native}=await chatSetup(t);
 for(const name of ['Bustus','kaynem12'])native.onmessage({data:JSON.stringify({type:'chat',id:'other',name,text:'Hello'})});
 const lines=[...doc.getElementById('epik-chat-log').children];assert.deepEqual(lines.map(line=>line.textContent),['[Bustus]: Hello','[kaynem12]: Hello']);assert(lines.every(line=>line.children.length===2));
});
