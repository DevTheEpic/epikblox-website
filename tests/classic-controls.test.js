import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import * as T from 'three';
import {createClassicSettings} from '../epikblox-blank/public/classic-settings.js';
import {createRenderQuality} from '../epikblox-blank/public/render-quality.js';
import {createClassicCameraControls} from '../epikblox-blank/public/classic-camera-controls.js';
import {createClassicCapture} from '../epikblox-blank/public/classic-capture.js';
import {createClassicHUD} from '../epikblox-blank/public/classic-hud.js';
import {handleFriends} from '../src/friends.js';
import {handleCatalog} from '../src/catalog.js';
import {memoryDatabase} from './helpers/memory-database.js';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function browser(t){
 const dom=new JSDOM('<!doctype html><canvas></canvas>',{url:'https://epik.test/play/crossroads'}),win=dom.window,doc=win.document;
 const names=['window','document','navigator','matchMedia','addEventListener','removeEventListener'];const previous=Object.fromEntries(names.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 win.matchMedia=()=>({matches:false,addEventListener(){}});for(const [key,value] of Object.entries({window:win,document:doc,navigator:win.navigator,matchMedia:win.matchMedia,addEventListener:win.addEventListener.bind(win),removeEventListener:win.removeEventListener.bind(win)}))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
 const clean=[];t.after(()=>{for(const fn of clean.reverse())fn();win.close();for(const key of names){if(previous[key])Object.defineProperty(globalThis,key,previous[key]);else delete globalThis[key];}});return {win,doc,clean};
}
const action=(root,text)=>[...root.querySelectorAll('button')].find(b=>b.textContent===text);
test('settings reject corrupt persisted data, persist changes and actually control renderer resolution',()=>{
 const store=new Map(),storage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)};storage.setItem('epikblox.classic2013.settings',JSON.stringify({volume:900,graphics:-2,controlMode:'Admin',touchMode:'Follow Thumbstick'}));const settings=createClassicSettings({storage});assert.equal(settings.value.volume,1);assert.equal(settings.value.graphics,'auto');assert.equal(settings.value.controlMode,'Classic');assert.equal(settings.value.touchMode,'Follow Thumbstick');assert.equal(settings.set('graphics',NaN),false);
 let ratio;const quality=createRenderQuality({setPixelRatio:value=>ratio=value});const off=settings.subscribe((value,key)=>{if(key==='graphics')quality.setMode(value.graphics);});settings.set('graphics',1);assert.equal(ratio,.55);for(let i=0;i<300;i++)quality.sample(.1);assert.equal(ratio,.55);settings.set('graphics',10);assert.equal(ratio,1);assert.equal(createClassicSettings({storage}).value.graphics,10);off();
});
test('camera buttons zoom, mouse lock follows real pointer lock, releases cleanly and does not turn into first person',async t=>{
 const {doc,win}=browser(t),root=doc.createElement('div');root.innerHTML='<div id="classic-menu-dock"></div>';doc.body.append(root);const canvas=doc.querySelector('canvas'),camera=new T.PerspectiveCamera();camera.position.set(0,5,10);const controls={target:new T.Vector3(0,3,0),minDistance:.05,maxDistance:160,update(){camera.lookAt(this.target);camera.updateMatrixWorld();}};controls.update();
 const settings=createClassicSettings({storage:win.localStorage});settings.set('controlMode','Mouse Lock Switch');let locked=null,blocked=false;Object.defineProperty(doc,'pointerLockElement',{get:()=>locked});canvas.requestPointerLock=async()=>{locked=canvas;doc.dispatchEvent(new win.Event('pointerlockchange'));};doc.exitPointerLock=()=>{locked=null;doc.dispatchEvent(new win.Event('pointerlockchange'));};
 const cameraUI=createClassicCameraControls({root,canvas,camera,controls,settings,blocked:()=>blocked});t.after(()=>cameraUI.destroy());const before=camera.position.distanceTo(controls.target);root.querySelector('[aria-label="Zoom in"]').click();assert(camera.position.distanceTo(controls.target)<before);await root.querySelector('#classic-mouse-lock').onclick();assert(cameraUI.locked);const target=new T.Vector3(0,3,0);cameraUI.offsetTarget(target);assert(target.distanceTo(new T.Vector3(0,3,0))>1);assert(camera.position.distanceTo(controls.target)>1);
 settings.set('controlMode','Classic');assert.equal(cameraUI.locked,false);assert.equal(doc.pointerLockElement,null);const unchanged=camera.position.clone();blocked=true;root.querySelector('[aria-label="Zoom out"]').click();assert(camera.position.equals(unchanged));
});
test('recording requires a browser picker, stops shared tracks and only saves after confirmation',async t=>{
 const {doc,win}=browser(t),settings=createClassicSettings({storage:win.localStorage});let selects=0,stops=0,confirmations=0,saves=0,saveIt;const track=new win.EventTarget();track.stop=()=>stops++;const stream={getTracks:()=>[track],getVideoTracks:()=>[track]};
 class Recorder extends win.EventTarget{constructor(){super();this.state='inactive';this.mimeType='video/webm';}start(){this.state='recording';}stop(){if(this.state!=='recording')return;this.state='inactive';const e=new win.Event('dataavailable');e.data=new Blob(['video']);this.dispatchEvent(e);this.dispatchEvent(new win.Event('stop'));}}
 win.URL.createObjectURL=()=>{saves++;return 'blob:video';};win.URL.revokeObjectURL=()=>{};win.HTMLAnchorElement.prototype.click=()=>{};
 const capture=createClassicCapture({doc,settings,mediaDevices:{getDisplayMedia:async()=>{selects++;return stream;}},Recorder,confirmSave:(_blob,_name,save)=>{confirmations++;saveIt=save;}});t.after(()=>capture.destroy());assert.equal(selects,0);await capture.toggleRecording();assert.equal(selects,1);assert(capture.recording);assert.equal(doc.getElementById('classic-recording').hidden,false);await capture.toggleRecording();assert.equal(capture.recording,false);assert.equal(stops,1);assert.equal(confirmations,1);assert.equal(saves,0);saveIt();assert.equal(saves,1);
 const cancel=createClassicCapture({doc,settings,Recorder,mediaDevices:{getDisplayMedia:async()=>{const error=Error('cancel');error.name='NotAllowedError';throw error;}}});await cancel.toggleRecording();assert.equal(cancel.recording,false);cancel.destroy();
});
test('2013 notifications accept real friend requests and purchase prompts require an explicit choice',async t=>{
 const {doc,clean}=browser(t),me={_id:'me',playerId:1,username:'Me',usernameKey:'me',data:{ownedItems:[]}},other={_id:'other',playerId:2,username:'Other',usernameKey:'other'},db=memoryDatabase({users:[me,other],friendships:[{_id:'1:2',members:[1,2],sender:2,recipient:1,status:'pending',requestId:'request'}]});
 const api=(url,options={})=>(url.startsWith('/api/friends')?handleFriends:handleCatalog)(new Request('https://epik.test'+url,{...options,headers:{Origin:'https://epik.test',...options.headers}}),{},async()=>me,(_,fn)=>fn(db));
 const hud=createClassicHUD({equip:()=>{},resetInput:()=>{},playerName:'Me',fetcher:api});clean.push(()=>hud.destroy());await tick();await tick();assert.match(doc.getElementById('classic-notifications').textContent,/From Other/);doc.querySelector('.classic-notification>button').click();await action(doc,'Accept').onclick();assert.equal(db.rows.friendships[0].status,'accepted');assert.equal(doc.getElementById('classic-menu-overlay').hidden,true);
 await hud.promptPurchase('cone');assert.equal(db.rows.users[0].data.ownedItems.length,0);action(doc,'Cancel').click();assert.equal(db.rows.users[0].data.ownedItems.length,0);await hud.promptPurchase('cone');await action(doc,'Take Free').onclick();assert(db.rows.users[0].data.ownedItems.includes('cone'));assert.match(doc.getElementById('classic-menu-dialog').textContent,/You now own Cone/);
});
