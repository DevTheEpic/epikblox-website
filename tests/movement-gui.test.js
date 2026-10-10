import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import * as T from 'three';
import R from '@dimforge/rapier3d-compat';
import {Physics} from '../epikblox-blank/public/physics.js';
import {attachMovementInput} from '../epikblox-blank/public/movement-input.js';
import {createClassicHUD} from '../epikblox-blank/public/classic-hud.js';
import {createClassicCameraControls} from '../epikblox-blank/public/classic-camera-controls.js';
import {createClassicSettings} from '../epikblox-blank/public/classic-settings.js';
import {createSafeChat} from '../epikblox-blank/public/safechat.js';
await R.init();
test('holding W keeps the real player moving through Shift Lock and GUI clicks; typing and MENU pause input',async t=>{
 const dom=new JSDOM('<!doctype html><canvas></canvas>',{url:'https://epik.test/play/crossroads'}),win=dom.window,doc=win.document,previous=new Map();win.matchMedia=()=>({matches:false});
 for(const [key,value] of Object.entries({window:win,document:doc,navigator:win.navigator,matchMedia:win.matchMedia,addEventListener:win.addEventListener.bind(win),removeEventListener:win.removeEventListener.bind(win)})){previous.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});}
 const clean=[];t.after(()=>{for(const fn of clean.reverse())fn();win.close();for(const [key,value] of previous)if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];});
 const physics=new Physics(R,{parts:[{p:[0,-1,0],s:[400,2,400],q:[0,0,0,1],shape:1,solid:true}],spawns:[[0,.04,0]]},{authoritative:false});clean.push(()=>physics.dispose());
 const player=physics.add('me'),canvas=doc.querySelector('canvas'),keys=new Set(),resetInput=()=>keys.clear();let open=false,lock=null;
 clean.push(attachMovementInput({target:win,canvas,keys,onJump(){},blocked:()=>open,onTextFocus:resetInput}));
 const settings=createClassicSettings({storage:win.localStorage});settings.set('controlMode','Mouse Lock Switch');
 const hud=createClassicHUD({resetInput,equip(){},settings,playerName:'Me',fetcher:async()=>Response.json({items:[]}),onMenuChange:value=>open=value});clean.push(()=>hud.destroy());hud.players([{id:'other',name:'Other',playerId:2}]);
 const camera=new T.PerspectiveCamera(65,1,.03,1000);camera.position.set(0,5,14);const controls={target:new T.Vector3(0,5,0),minDistance:.05,maxDistance:160,update(){camera.lookAt(this.target);camera.updateMatrixWorld();}};controls.update();
 Object.defineProperty(doc,'pointerLockElement',{get:()=>lock});canvas.requestPointerLock=async()=>{lock=canvas;doc.dispatchEvent(new win.Event('pointerlockchange'));};doc.exitPointerLock=()=>{lock=null;doc.dispatchEvent(new win.Event('pointerlockchange'));};
 const cameraUI=createClassicCameraControls({root:hud.element,canvas,camera,controls,settings,resetInput,blocked:()=>open});clean.push(()=>cameraUI.destroy());
 const tree=JSON.parse(await readFile(new URL('../epikblox-blank/public/safechat.json',import.meta.url))),socket=Object.assign(new win.EventTarget(),{readyState:1,send(){}});
 const chat=await createSafeChat({camera,getSocket:()=>socket,getSelfId:()=>'me',getActor:()=>null,resetInput,fetcher:async()=>Response.json(tree)});clean.push(()=>chat.dispose());
 const key=(type,code,name=code,target=canvas)=>target.dispatchEvent(new win.KeyboardEvent(type,{code,key:name,bubbles:true,cancelable:true}));
 let n=0;const walk=()=>{const z=player.body.translation().z;for(let i=0;i<20;i++){physics.input(player,{n:++n,x:0,z:keys.has('KeyW')?-1:0,j:false});physics.step();}assert(player.body.translation().z<z-4,'held W continues moving the actual body');};
 key('keydown','KeyW','w');walk();key('keydown','ShiftLeft','Shift');assert(cameraUI.locked);walk();key('keyup','ShiftLeft','Shift');
 for(const selector of ['#inventory-toggle','#classic-tools button','.pl-header','.pl-bottom','.pl-row','#epik-chat-minimize','#epik-chat-toggle','[aria-label="Zoom in"]','#classic-mouse-lock']){
  const button=doc.querySelector(selector);assert(button,selector);button.focus();button.dispatchEvent(new win.MouseEvent('pointerdown',{button:0,bubbles:true}));button.click();assert(keys.has('KeyW'),selector+' must not clear held W');walk();
 }
 const button=doc.querySelector('#epik-chat-minimize');button.addEventListener('keyup',e=>e.stopPropagation());key('keyup','KeyW','w',button);assert(!keys.has('KeyW'),'release reaches input even when the GUI stops bubbling');
 key('keydown','KeyW','w',button);assert(keys.has('KeyW'));chat.focus();assert(!keys.size);key('keydown','KeyW','w',doc.querySelector('#epik-chat-input'));assert(!keys.size,'typing never moves the avatar');
 canvas.focus();key('keydown','KeyW','w');doc.querySelector('#classic-menu-button').click();assert(open);assert(!keys.size);key('keydown','KeyW','w');assert(!keys.size,'MENU still pauses walking');
});
