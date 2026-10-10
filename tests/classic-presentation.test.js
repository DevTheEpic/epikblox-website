import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import * as T from 'three';
import {installGameCursor,GAME_CURSORS} from '../epikblox-blank/public/game-cursor.js';
import {CURSOR_ART} from '../epikblox-blank/public/cursor-art.js';
import {attachRightDragCamera} from '../epikblox-blank/public/right-drag-camera.js';
import {createClassicNameplate} from '../epikblox-blank/public/classic-nameplate.js';

function cursorSetup(t){
 const dom=new JSDOM('<!doctype html><canvas></canvas><button>MENU</button><input>'),win=dom.window,doc=win.document,canvas=doc.querySelector('canvas');
 const camera=new T.PerspectiveCamera(65,1,.1,1000);camera.position.set(0,5,14);
 const controls=Object.assign(new T.EventDispatcher(),{target:new T.Vector3(0,5,0),enabled:true,enableRotate:true,rotateSpeed:1.2,minPolarAngle:0,maxPolarAngle:Math.PI,update(){camera.lookAt(this.target);camera.updateMatrixWorld();this.dispatchEvent({type:'change'});}});controls.update();
 let capture=null,lock=null,center=false;
 Object.defineProperty(doc,'pointerLockElement',{get:()=>lock});Object.defineProperty(canvas,'clientHeight',{value:800});
 const changeLock=value=>{lock=value;doc.dispatchEvent(new win.Event('pointerlockchange'));};
 canvas.requestPointerLock=()=>{changeLock(canvas);return Promise.resolve();};doc.exitPointerLock=()=>changeLock(null);
 canvas.setPointerCapture=id=>capture=id;canvas.hasPointerCapture=id=>capture===id;canvas.releasePointerCapture=()=>capture=null;
 const cursor=installGameCursor(doc),detach=attachRightDragCamera(canvas,camera,controls,{isFirstPerson:()=>center,onHold:(x,y)=>cursor.freeze(x,y),onRelease:()=>cursor.unfreeze()});
 const sync=()=>cursor.center(!!doc.pointerLockElement&&center);doc.addEventListener('pointerlockchange',sync);
 const send=(type,props={},target=canvas)=>{const e=new win.MouseEvent(type,{bubbles:true,cancelable:true,clientX:230,clientY:180,button:2,buttons:2,...props});for(const [k,v]of Object.entries({pointerType:'mouse',pointerId:1,movementX:0,movementY:0,...props}))if(['pointerType','pointerId','movementX','movementY'].includes(k))Object.defineProperty(e,k,{value:v});target.dispatchEvent(e);};
 t.after(()=>{detach();cursor.dispose();win.close();});return{win,doc,canvas,camera,controls,cursor,send,changeLock,setCentered:value=>{center=value;sync();},image:doc.getElementById('epik-locked-cursor')};
}
test('right click rotates the camera but keeps the visible cursor fixed until release',t=>{
 const s=cursorSetup(t),before=s.camera.position.clone();s.send('pointerdown');assert.equal(s.doc.pointerLockElement,s.canvas);assert.equal(s.image.hidden,false);assert.equal(s.image.style.left,'190px');assert.equal(s.image.style.top,'140px');assert.equal(s.image.getAttribute('src'),CURSOR_ART.arrow.src);
 s.send('pointermove',{clientX:470,clientY:400,movementX:45,movementY:12},s.win);assert(!s.camera.position.equals(before));assert.equal(s.image.style.left,'190px');assert.equal(s.image.style.top,'140px');
 s.send('pointerup',{buttons:0},s.win);assert.equal(s.doc.pointerLockElement,null);assert.equal(s.image.hidden,false);assert.equal(s.doc.documentElement.classList.contains('epik-cursor-frozen'),false);
 s.send('pointerdown');s.changeLock(null);assert(!s.image.hidden,'Escape or browser unlock keeps the normal cursor visible');
});
test('first person uses the real centered Roblox image and survives right-click release',t=>{
 const s=cursorSetup(t);s.setCentered(true);s.send('pointerdown',{button:0,buttons:1});assert.equal(s.image.getAttribute('src'),CURSOR_ART.locked.src);assert.equal(s.image.style.left,(s.win.innerWidth/2-16)+'px');
 s.cursor.set('gun');assert.equal(s.image.getAttribute('src'),CURSOR_ART.locked.src);s.send('pointerdown');s.send('pointerup',{buttons:0},s.win);assert.equal(s.doc.pointerLockElement,s.canvas);assert(!s.image.hidden);
 s.changeLock(null);assert(!s.image.hidden);assert.equal(s.doc.documentElement.style.getPropertyValue('--epik-game-cursor'),GAME_CURSORS.gun);
 s.cursor.dispose();assert.equal(s.doc.querySelector('#epik-locked-cursor'),null);assert(!s.doc.documentElement.classList.contains('epik-game-cursor'));
});
test('shift lock uses the original default arrow even while a tool is equipped',t=>{
 const s=cursorSetup(t);s.setCentered(true);s.send('pointerdown',{button:0,buttons:1});s.cursor.center(true,'arrow');s.cursor.set('gun');
 assert.equal(s.image.getAttribute('src'),CURSOR_ART.arrow.src);assert.equal(s.image.style.left,(s.win.innerWidth/2-40)+'px');assert(!s.image.hidden);
 s.cursor.center(true,'locked');assert.equal(s.image.getAttribute('src'),CURSOR_ART.locked.src);
});
test('denied pointer lock, lost button-up and late lock approval cannot leave the cursor stuck',t=>{
 const s=cursorSetup(t);s.canvas.requestPointerLock=()=>Promise.reject(new Error('Denied'));s.send('pointerdown');assert(!s.image.hidden);s.send('pointermove',{buttons:0},s.win);assert(!s.image.hidden);
 s.changeLock(s.canvas);assert.equal(s.doc.pointerLockElement,null);assert(!s.image.hidden);
 s.canvas.requestPointerLock=()=>{};s.send('pointerdown');s.controls.enabled=false;s.send('pointermove',{},s.win);assert(!s.image.hidden);
});
test('embedded cursors are exactly the supplied original PNGs and never request a network fallback',async()=>{
 for(const [key,file]of Object.entries({arrow:'ArrowCursor',gun:'GunCursor',wait:'GunWaitCursor',locked:'MouseLockedCursor'})){
  const bytes=await readFile(new URL('../epikblox-blank/public/assets/ui-2013/'+file+'.png',import.meta.url));assert.deepEqual(Buffer.from(CURSOR_ART[key].src.split(',')[1],'base64'),bytes);assert.match(GAME_CURSORS[key],/^url\("data:image\/png;base64,/);assert.match(GAME_CURSORS[key],/, none$/);
 }
});
test('the cursor stays visible over buttons at every viewport edge and restores after leaving the window',t=>{
 const s=cursorSetup(t),button=s.doc.querySelector('button');
 assert.equal(s.doc.styleSheets[0].cssRules[0].style.cursor,'none');
 for(const [x,y] of [[1,1],[s.win.innerWidth-1,1],[s.win.innerWidth-1,s.win.innerHeight-1],[1,s.win.innerHeight-1]]){
  s.send('pointermove',{clientX:x,clientY:y,buttons:0},button);
  assert(!s.image.hidden);assert.equal(parseInt(s.image.style.left)+40,x);assert.equal(parseInt(s.image.style.top)+40,y);
 }
 s.send('pointerout',{relatedTarget:null,buttons:0},button);assert(s.image.hidden);
 s.send('pointermove',{buttons:0},button);assert(!s.image.hidden);
 s.win.dispatchEvent(new s.win.Event('blur'));assert(s.image.hidden);
 s.send('pointermove',{buttons:0},button);assert(!s.image.hidden);
});
function nameplateSetup(t){
 const operations=[],ctx={setTransform(){},clearRect(){operations.length=0;},strokeText(text){operations.push({kind:'outline',text});},fillText(text){operations.push({kind:'text',text,color:this.fillStyle,font:this.font});},fillRect(x,y,width,height){operations.push({kind:'rect',x,y,width,height,color:this.fillStyle});}};
 const actor={root:new T.Group(),headPoint:new T.Vector3(0,5.5,0)},camera=new T.PerspectiveCamera(65,1,.1,1000);camera.position.set(0,6,14);camera.lookAt(0,6,0);camera.updateMatrixWorld();
 let height=800;const plate=createClassicNameplate(actor,{document:{createElement:()=>({getContext:()=>ctx})},getViewportHeight:()=>height});t.after(()=>plate.dispose());return{actor,camera,plate,operations,setHeight:v=>height=v};
}
test('overhead labels follow the head, use outlined names and keep a full-health bar visible',t=>{
 const {actor,camera,plate,operations}=nameplateSetup(t);plate.status({name:'Other',nameColor:'#ff00ff',health:100,maxHealth:100});plate.update(camera);
 assert(plate.label.visible);assert.equal(plate.label.parent,actor.root);assert.equal(plate.label.position.y,6.2);assert.deepEqual(operations.find(x=>x.kind==='text'),{kind:'text',text:'Other',color:'#ffffff',font:'bold 14px Arial,sans-serif'});
 assert.equal(operations.find(x=>x.color==='#00d000').width,60);assert(operations.some(x=>x.kind==='outline'));assert.equal(plate.label.material.depthTest,false,'accessories cannot occlude usernames');assert.equal(plate.label.renderOrder,1000);assert.equal(plate.label.material.sizeAttenuation,false);
 plate.status({name:'Other',team:'#ff0000',health:25,maxHealth:100});assert.equal(operations.find(x=>x.color==='#00d000').width,15);assert.equal(operations.find(x=>x.kind==='text').color,'#ff0000');
 plate.status({name:'Other',health:200,maxHealth:100});assert.equal(operations.find(x=>x.color==='#00d000').width,60);
 plate.update(camera,false);assert.equal(plate.label.visible,false);plate.update(camera);assert(plate.label.visible);plate.status({name:'Other',dead:true,health:0});plate.update(camera);assert.equal(plate.label.visible,false);
});
test('nameplates remain screen sized across zoom and resize, hide behind the camera, and release GPU resources',t=>{
 const {actor,camera,plate,setHeight}=nameplateSetup(t);plate.status({name:'Other',health:100});
 for(const [distance,height,fov,zoom]of [[14,800,65,1],[60,800,65,1],[30,400,90,1.5]]){
  camera.position.set(0,6,distance);camera.fov=fov;camera.zoom=zoom;camera.updateProjectionMatrix();camera.updateMatrixWorld();setHeight(height);plate.update(camera);assert(plate.label.visible);
  assert(Math.abs(plate.label.scale.y*camera.projectionMatrix.elements[5]*height/2-32)<1e-8);
 }
 actor.root.position.z=150;plate.update(camera);assert.equal(plate.label.visible,false);actor.root.position.z=-150;plate.update(camera);assert.equal(plate.label.visible,false);
 let textureDisposed=false,materialDisposed=false;plate.label.material.map.addEventListener('dispose',()=>textureDisposed=true);plate.label.material.addEventListener('dispose',()=>materialDisposed=true);plate.dispose();assert(textureDisposed&&materialDisposed);assert.equal(actor.root.children.length,0);
});
