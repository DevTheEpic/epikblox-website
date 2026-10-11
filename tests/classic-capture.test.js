import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {JSDOM} from 'jsdom';
import {createClassicCapture} from '../epikblox-blank/public/classic-capture.js';
import {createCaptureHUD,prepareCaptureDocument} from '../epikblox-blank/public/capture-hud.js';
import {createClassicHUD} from '../epikblox-blank/public/classic-hud.js';
import {createAdminPanel} from '../epikblox-blank/public/admin-panel.js';
import {installGameCursor,getGameCursorCapture} from '../epikblox-blank/public/game-cursor.js';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
function setup(t,{mode='save',rejectHUD=false,recorderFailure=false}={}){
 const dom=new JSDOM('<!doctype html><canvas id="game"></canvas>',{url:'https://epik.test/play/crossroads'}),win=dom.window,doc=win.document,canvas=doc.getElementById('game');canvas.width=1920;canvas.height=1080;canvas.frameId=0;canvas.style.filter='brightness(1.25)';
 const downloads=[],notices=[],outputs=[],streams=[],audio=[],connections=[],disconnections=[],recorders=[];let shareRequests=0,saveIt;
 Object.defineProperty(win.navigator,'mediaDevices',{value:{getDisplayMedia(){shareRequests++;throw Error('Must never request screen sharing');},getUserMedia(){throw Error('Must never request a microphone');}}});
 win.URL.createObjectURL=blob=>{downloads.push(blob);return 'blob:download-'+downloads.length;};win.URL.revokeObjectURL=()=>{};win.HTMLAnchorElement.prototype.click=()=>{};
 const track=kind=>{const t=new win.EventTarget();t.kind=kind;t.stopped=0;t.stop=()=>t.stopped++;return t;};
 const makeStream=tracks=>({tracks,getTracks(){return this.tracks;},getVideoTracks(){return this.tracks.filter(t=>t.kind==='video');},getAudioTracks(){return this.tracks.filter(t=>t.kind==='audio');},addTrack(t){this.tracks.push(t);}});
 win.HTMLCanvasElement.prototype.getContext=function(){if(!this.context){outputs.push(this);const out=this;this.context={filter:'none',fillRect(){},drawImage(source){out.layers??=[];out.layers.push(source);if(source===canvas){out.frameId=source.frameId;out.filter=this.filter;}}};}return this.context;};
 win.HTMLCanvasElement.prototype.toBlob=function(callback,type){const data=JSON.stringify({frame:this.frameId,hud:this.layers?.some(layer=>layer.hud),width:this.width,height:this.height});queueMicrotask(()=>callback(new Blob([data],{type})));};
 win.HTMLCanvasElement.prototype.captureStream=function(fps){assert.equal(fps,24);const stream=makeStream([track('video')]);stream.canvas=this;streams.push(stream);return stream;};
 const audioNode={context:{createMediaStreamDestination(){const mix={stream:makeStream([track('audio')])};audio.push(mix);return mix;}},connect:mix=>connections.push(mix),disconnect:mix=>disconnections.push(mix)};
 class Recorder extends win.EventTarget{
  static isTypeSupported(type){return type==='video/webm;codecs=vp8,opus';}
  constructor(stream,options){super();if(recorderFailure)throw Error('Encoder unavailable');this.options=options;this.stream=stream;this.mimeType=options.mimeType||'video/webm';this.state='inactive';recorders.push(this);}
  start(){this.state='recording';}
  stop(){if(this.state==='inactive')return;this.state='inactive';queueMicrotask(()=>{const e=new win.Event('dataavailable');e.data=new Blob(['encoded frame '+this.stream.canvas.frameId],{type:this.mimeType});this.dispatchEvent(e);this.dispatchEvent(new win.Event('stop'));});}
 }
 let hudLoads=0,hudCalls=0,hudDisposed=0;const overlay={hud:true};
 const capture=createClassicCapture({doc,canvas,audioNode,settings:{value:{captureMode:mode}},Recorder,createHUD:async()=>{hudLoads++;return{snapshot:async()=>{hudCalls++;if(rejectHUD)throw Error('Cannot render overlay');return overlay;},dispose:()=>hudDisposed++};},notify:(title,text)=>notices.push({title,text}),confirmSave:(_blob,_name,save)=>{saveIt=save;}});
 t.after(()=>{capture.destroy();win.close();});
 const start=async()=>{const task=capture.toggleRecording();await tick();canvas.frameId=7;capture.frame(0);await task;};
 return{doc,win,canvas,capture,start,outputs,streams,audio,connections,disconnections,downloads,notices,recorders,get shareRequests(){return shareRequests;},get hudLoads(){return hudLoads;},get hudDisposed(){return hudDisposed;},save:()=>saveIt()};
}
test('screenshot waits for a rendered frame, preserves it after WebGL clears, and includes HUD without sharing',async t=>{
 const s=setup(t);assert.equal(s.hudLoads,0);const task=s.capture.screenshot();await tick();assert.equal(s.downloads.length,0);s.canvas.frameId=42;s.capture.frame();s.canvas.frameId=0;await task;
 assert.deepEqual(JSON.parse(await s.downloads[0].text()),{frame:42,hud:true,width:960,height:540});assert.equal(s.downloads[0].type,'image/png');assert.equal(s.outputs[0].filter,'brightness(1.25)');assert.equal(s.shareRequests,0);assert.equal(s.hudLoads,1);
});
test('recording uses canvas frames plus game audio and the original Stop button saves a nonempty video',async t=>{
 const s=setup(t);await s.start();assert(s.capture.recording);assert.equal(s.streams[0].getVideoTracks().length,1);assert.equal(s.streams[0].getAudioTracks().length,1);assert.equal(s.connections.length,1);assert.equal(s.streams[0].canvas.width,960);assert.equal(s.streams[0].canvas.height,540);
 const button=s.doc.getElementById('classic-recording');assert.equal(button.hidden,false);assert.match(button.querySelector('img').src,/RecordStop.png$/);assert(s.doc.body.classList.contains('classic-recording-active'));
 s.canvas.frameId=19;s.capture.frame(100);assert.equal(s.streams[0].canvas.frameId,19);await button.onclick();assert(!s.capture.recording);assert(button.hidden);assert.equal(s.disconnections[0],s.connections[0]);assert(s.streams[0].getTracks().every(t=>t.stopped===1));assert.match(await s.downloads[0].text(),/frame 19/);assert.equal(s.shareRequests,0);
 await s.start();assert.equal(button.disabled,false);assert.equal(button.getAttribute('aria-label'),'Stop Recording');await s.capture.toggleRecording();assert.equal(s.downloads.length,2);
});
test('capture settings retain Save/Discard and screenshots also work during a recording',async t=>{
 const s=setup(t,{mode:'ask'});await s.start();const screenshot=s.capture.screenshot();await tick();s.canvas.frameId=21;s.capture.frame(100);await screenshot;assert(s.capture.recording);assert.equal(s.downloads.length,1);
 await s.capture.toggleRecording();assert.equal(s.downloads.length,1);s.save();assert.equal(s.downloads.length,2);
});
test('video holds 24 FPS on 60 and 144 Hz render loops and screenshots use the same smaller resolution',async t=>{
 for(const hz of [60,144]){
  const s=setup(t);await s.start();assert.equal(s.recorders[0].options.videoBitsPerSecond,1800000);
  const out=s.streams[0].canvas;out.layers=[];
  for(let i=0;i<hz;i++)s.capture.frame(i*1000/hz);
  assert.equal(out.layers.filter(layer=>layer===s.canvas).length,24);
  out.layers=[];s.capture.frame(60000);assert.equal(out.layers.filter(layer=>layer===s.canvas).length,1,'resume skips stale frames');
  const shot=s.capture.screenshot();await tick();s.capture.frame(61000);await shot;
  const image=JSON.parse(await s.downloads[0].text());assert.equal(image.width,out.width);assert.equal(image.height,out.height);
  await s.capture.toggleRecording();
 }
});
test('normal unlocked cursor above the larger Stop button is included in video and screenshots',async t=>{
 const s=setup(t),cursor=installGameCursor(s.doc);t.after(()=>cursor.dispose());await s.start();
 const button=s.doc.getElementById('classic-recording'),art=button.querySelector('img');assert.equal(art.width,89);assert.equal(art.height,41);
 button.dispatchEvent(new s.win.MouseEvent('pointermove',{bubbles:true,clientX:s.win.innerWidth-5,clientY:10}));
 const image=getGameCursorCapture(s.doc).image;assert(s.doc.getElementById('epik-locked-cursor').hidden);assert(!s.doc.pointerLockElement);
 Object.defineProperties(image,{complete:{value:true},naturalWidth:{value:80}});
 image.getBoundingClientRect=()=>{throw Error('Cursor capture must not read layout');};
 s.capture.frame(100);assert(s.streams[0].canvas.layers.includes(image));
 const shot=s.capture.screenshot();await tick();s.capture.frame(150);await shot;
 assert(s.outputs.at(-1).layers.includes(image));await s.capture.toggleRecording();
});
test('encoder failure releases only the recording audio branch and media tracks',async t=>{
 const s=setup(t,{recorderFailure:true});await assert.rejects(s.start(),/Encoder unavailable/);assert(!s.capture.recording);assert.equal(s.disconnections[0],s.connections[0]);assert(s.streams[0].getTracks().every(t=>t.stopped===1));assert(s.doc.getElementById('classic-recording').hidden);assert.equal(s.downloads.length,0);
});
test('leaving while a frame is pending rejects the capture and releases its HUD resources',async t=>{
 const s=setup(t),pending=s.capture.screenshot(),result=assert.rejects(pending,/Capture closed/);await tick();s.capture.destroy();await result;assert.equal(s.hudDisposed,1);assert.equal(s.downloads.length,0);assert.equal(s.doc.getElementById('classic-recording'),null);
});
test('leaving during recording stops tracks without saving discarded data or muting game audio',async t=>{
 const s=setup(t);await s.start();s.capture.destroy();await tick();assert(s.streams[0].getTracks().every(t=>t.stopped>=1));assert(s.disconnections.every(node=>node===s.connections[0]));assert.equal(s.downloads.length,0);assert.equal(s.hudDisposed,1);
});
test('a failed interface capture cannot silently save a screenshot or video missing chat and usernames',async t=>{
 const s=setup(t,{rejectHUD:true});await assert.rejects(s.capture.screenshot(),/interface could not be captured/);
 await assert.rejects(s.capture.toggleRecording(),/interface could not be captured/);assert.equal(s.downloads.length,0);assert(!s.capture.recording);assert.equal(s.streams.length,0);
});
test('HUD capture excludes WebGL and other surfaces, caches unchanged layouts, and never renders concurrently',async t=>{
 const dom=new JSDOM('<!doctype html><canvas></canvas><div id="classic-hud">Health</div>'),doc=dom.window.document;let calls=0,options,resolve;const hud=createCaptureHUD({doc,render:(_root,opts)=>{calls++;options=opts;return new Promise(r=>resolve=r);}});t.after(()=>{hud.dispose();dom.window.close();});
 const a=hud.snapshot(),b=hud.snapshot();assert.equal(a,b);await tick();assert.equal(calls,1);assert(options.ignoreElements(doc.querySelector('canvas')));assert(!options.ignoreElements(doc.querySelector('#classic-hud')));assert(!options.ignoreElements(doc.createElement('canvas')),'GUI canvases remain included');assert(options.ignoreElements(doc.createElement('iframe')));assert.equal(options.allowTaint,false);assert.equal(options.backgroundColor,null);
 const image={};resolve(image);assert.equal(await a,image);assert.equal(await hud.snapshot(),image);assert.equal(calls,1);options.onclone(doc);assert.equal(doc.body.style.backgroundColor,'transparent');hud.dispose();assert.equal(await hud.snapshot(),null);
});
test('excluding the world canvas preserves a full transparent viewport with chat, usernames and every GUI root',()=>{
 const dom=new JSDOM('<!doctype html><style>body{margin:0;overflow:hidden}#classic-hud,#epik-chat,.epik-chat-bubbles{position:fixed}</style><canvas id="game"></canvas><div id="classic-hud"><div id="player-list">Bustus</div><div id="classic-tools">Rocket</div><div id="classic-health">HEALTH</div></div><div id="epik-chat">[Other]: Hello</div><div class="epik-chat-bubbles">Hello</div><button id="classic-recording">Stop</button>'),doc=dom.window.document;
 const clone=new JSDOM(doc.documentElement.outerHTML).window.document;clone.querySelector('canvas').remove();prepareCaptureDocument(clone,1366,768);
 try{
  for(const node of [clone.documentElement,clone.body]){assert.equal(node.style.height,'768px');assert.equal(node.style.width,'1366px');assert.equal(node.style.overflow,'visible');assert.equal(node.style.background,'transparent');}
  for(const text of ['Bustus','Rocket','HEALTH','[Other]: Hello','Stop'])assert(clone.body.textContent.includes(text));assert(clone.querySelector('.epik-chat-bubbles'));
  assert.equal(doc.body.style.height,'','capturing cannot resize the actual game');assert(doc.querySelector('#game'));
 }finally{clone.defaultView.close();dom.window.close();}
});
test('a screenshot refreshes chat arriving during a video snapshot and scroll events invalidate the cache',async t=>{
 const dom=new JSDOM('<!doctype html><canvas></canvas><div id="epik-chat-log">[First]: One</div>'),doc=dom.window.document,log=doc.querySelector('#epik-chat-log');
 const renders=[];let clock=0;t.mock.method(dom.window.performance,'now',()=>clock);
 const hud=createCaptureHUD({doc,render:()=>new Promise(resolve=>renders.push({text:log.textContent,resolve}))});t.after(()=>{hud.dispose();dom.window.close();});
 const video=hud.snapshot();await tick();log.textContent='[Second]: New message';const screenshot=hud.snapshot({force:true});assert.equal(renders.length,1);
 renders[0].resolve({text:renders[0].text});await video;await tick();assert.equal(renders.length,2);renders[1].resolve({text:renders[1].text});assert.equal((await screenshot).text,'[Second]: New message');
 clock=2000;log.scrollTop=30;log.dispatchEvent(new dom.window.Event('scroll'));const scrolled=hud.snapshot();await tick();assert.equal(renders.length,3);renders[2].resolve({});await scrolled;
});
test('MENU and touch SVG artwork is embedded into captures and reused without changing the visible GUI',async t=>{
 const dom=new JSDOM('<!doctype html><canvas></canvas><svg><image href="/assets/ui-2013/TouchControlsSheet.png"/></svg>',{url:'https://epik.test/play/crossroads'}),doc=dom.window.document;let calls=0;
 const png=await readFile(new URL('../epikblox-blank/public/assets/ui-2013/TouchControlsSheet.png',import.meta.url));
 const hud=createCaptureHUD({doc,fetcher:async url=>{assert.equal(url,'https://epik.test/assets/ui-2013/TouchControlsSheet.png');calls++;return new Response(png,{headers:{'Content-Type':'image/png'}});},render:async(root,options)=>{
  const clone=new JSDOM(root.ownerDocument.documentElement.outerHTML);try{await options.onclone(clone.window.document);return{href:clone.window.document.querySelector('image').getAttribute('href')};}finally{clone.window.close();}
 }});t.after(()=>{hud.dispose();dom.window.close();});
 const first=await hud.snapshot({force:true}),second=await hud.snapshot({force:true});assert.equal(first.href,'data:image/png;base64,'+png.toString('base64'));assert.equal(second.href,first.href);assert.equal(calls,1);assert.equal(doc.querySelector('image').getAttribute('href'),'/assets/ui-2013/TouchControlsSheet.png');
});
function globals(t,win){const previous=new Map();for(const [key,value]of Object.entries({document:win.document,window:win,navigator:win.navigator,matchMedia:()=>({matches:false}),addEventListener:win.addEventListener.bind(win),removeEventListener:win.removeEventListener.bind(win)})){previous.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});}return()=>{for(const [key,value]of previous)if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];};}
test('the admin button is absent while authorized F2 controls and player-list icons remain',t=>{
 const dom=new JSDOM('<!doctype html><canvas></canvas>',{url:'https://epik.test/play/crossroads'}),win=dom.window,doc=win.document;const restore=globals(t,win);const messages=[],panel=createAdminPanel({send:value=>messages.push(value)}),hud=createClassicHUD({playerName:'Bustus'});t.after(()=>{panel.destroy();hud.destroy();restore();win.close();});
 assert.equal(doc.getElementById('admin-toggle'),null);assert(doc.getElementById('admin-panel').hidden);win.dispatchEvent(new win.KeyboardEvent('keydown',{code:'F2'}));assert.equal(doc.getElementById('admin-panel').hidden,false);assert.deepEqual(messages[0],{op:'roster'});
 hud.players([{id:'1',name:'Bustus'},{id:'2',name:'kaynem12'}]);assert(doc.querySelector('.pl-player img'),'player-list badges remain');
});
test('MENU closes before screenshot/recording, and F12 and PrintScreen call the same capture actions',async t=>{
 const dom=new JSDOM('<!doctype html><canvas></canvas>',{url:'https://epik.test/play/crossroads'}),win=dom.window,doc=win.document;const restore=globals(t,win);let shots=0,records=0;
 const closed=()=>assert(doc.getElementById('classic-menu-overlay').hidden);const hud=createClassicHUD({services:{capture:{screenshot:async()=>{closed();shots++;},toggleRecording:async()=>{closed();records++;}}}});t.after(()=>{hud.destroy();restore();win.close();});
 doc.getElementById('classic-menu-button').click();[...doc.querySelectorAll('button')].find(b=>b.textContent==='Screenshot').click();await tick();assert.equal(shots,1);
 for(const key of ['F12','PrintScreen']){const event=new win.KeyboardEvent('keydown',{key,cancelable:true,bubbles:true});doc.querySelector('canvas').dispatchEvent(event);assert(event.defaultPrevented);}await tick();assert.equal(records,1);assert.equal(shots,2);
});
test('the real render-loop hook saves the completed world, first-person tools and current-frame bubbles before the frame is released',async t=>{
 const s=setup(t),pending=s.capture.screenshot();await tick();
 const source=await readFile(new URL('../epikblox-blank/public/game.js',import.meta.url),'utf8'),start=source.indexOf('    try{renderer.render(scene,camera);'),end=source.indexOf('\n  }\n\n  audioReady',start);
 assert(start>=0&&end>start);
 vm.runInNewContext(source.slice(start,end),{renderer:{render(){s.canvas.frameId=1;}},scene:{},camera:{position:{copy(){s.canvas.frameId=0;}},updateMatrixWorld(){}},firstPersonTools:{render(){s.canvas.frameId=2;}},safeChat:{render(){s.canvas.frameId=3;}},capture:s.capture,now:100,restoreMap(){},hiddenActors:[],orbitPosition:{}});
 await pending;assert.equal(JSON.parse(await s.downloads[0].text()).frame,3);assert.equal(s.canvas.frameId,0);
});
