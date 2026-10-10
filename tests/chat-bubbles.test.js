import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createChatBubbles,layoutBubble,drawBubbleFrame} from '../epikblox-blank/public/chat-bubbles.js';
function setup(t){
 const canvases=[],win={innerWidth:1000,innerHeight:700};
 const doc={defaultView:win,createElement(){const ctx={measureText:s=>({width:[...s].length*8}),setTransform(){},fillText(){},drawImage(){},save(){},restore(){},translate(){},scale(){},beginPath(){},roundRect(){},fill(){},stroke(){},moveTo(){},lineTo(){}};const canvas={getContext:()=>ctx};canvases.push(canvas);return canvas;}};
 const camera=new T.PerspectiveCamera(65,1000/700,.1,1000);camera.position.set(0,5,20);camera.lookAt(0,4,0);
 const actor={headPoint:new T.Vector3(0,4,0),root:new T.Group()},actors=new Map([['other',actor],['me',actor]]);
 const layer=createChatBubbles({camera,getActor:id=>actors.get(id),getSelfId:()=> 'me',document:doc,loadImage:async()=>({})});t.after(()=>layer.dispose());
 let scene,view;const renderer={autoClear:true,render(s,v){scene=s;view=v;}};
 return{layer,camera,actor,actors,win,renderer,canvases,get scene(){return scene;},get view(){return view;},frame(now=0){layer.update(now);layer.render(renderer);return scene?.children[0];}};
}
test('bubbles stay on the projected head through every moving camera/actor frame without rerasterizing',async t=>{
 const s=setup(t);s.layer.add('other','Testing camera movement',0);await Promise.resolve();await Promise.resolve();let sprite=s.frame(),version=sprite.material.map.version,previous;
 for(let i=0;i<120;i++){
  s.camera.position.set(Math.sin(i/30)*10,5+i/100,20);s.camera.lookAt(0,4,0);s.actor.root.position.x=Math.sin(i/20);sprite=s.frame(i*16);
  const p=s.actor.root.localToWorld(s.actor.headPoint.clone().add(new T.Vector3(0,1,0))).project(s.camera);
  assert(Math.abs(sprite.position.x-(p.x+1)*500)<1e-8);assert(Math.abs(sprite.position.y-(p.y+1)*350)<1e-8);
  assert.equal(sprite.material.map.version,version,'camera movement must not upload new textures or clone DOM');
  if(i)assert.notEqual(sprite.position.x,previous);previous=sprite.position.x;
 }
 assert.equal(s.canvases.length,1);assert.equal(s.renderer.autoClear,true);
});
test('long text and unbroken Unicode tokens wrap within 230 pixels with bounded height',()=>{
 for(const message of ['A long sentence with lots of words '.repeat(5).slice(0,160),'W'.repeat(160),'🧱'.repeat(80)]){
  const measure=s=>[...s].length*9,layout=layoutBubble(message,measure);
  assert(layout.width<=230);assert(layout.height<=180);assert(layout.lines.every(line=>measure(line)<=202));assert.equal(layout.lines.join('').replaceAll(' ',''),message.trim().replaceAll(' ',''));
 }
 assert(layoutBubble('Hi',s=>s.length*8).width<100);
});
test('bubble background keeps fixed-size corners instead of stretching the whole image',()=>{
 const calls=[],ctx={save(){},restore(){},translate(){},scale(){},drawImage(...args){calls.push(args);}};drawBubbleFrame(ctx,{},0,0,230,180);
 assert.equal(calls.length,9);for(const i of [3,5,6,8]){assert.equal(calls[i][7],10);assert.equal(calls[i][8],10);}assert(calls.every(call=>call[2]+call[4]<=48),'the built-in tail must never be stretched into the frame');
});
test('bubbles expire, stay bounded, hide behind the camera and dispose their GPU resources',t=>{
 const s=setup(t);s.layer.add('other','One',0);let sprite=s.frame();let released=0;sprite.material.map.addEventListener('dispose',()=>released++);sprite.material.addEventListener('dispose',()=>released++);
 s.actor.root.position.z=40;s.frame(16);assert.equal(sprite.visible,false);s.actor.root.position.z=0;s.frame(32);assert(sprite.visible);
 s.layer.add('me','Self',32);s.actor.root.visible=false;s.frame(48);assert.equal(s.scene.children[1].visible,false);s.actor.root.visible=true;
 s.frame(10033);assert.equal(s.scene.children.length,0);assert.equal(released,2);
 for(let i=0;i<30;i++){s.actors.set(String(i),s.actor);s.layer.add(String(i),'Hello',20000);}s.frame(20001);assert.equal(s.scene.children.length,24);s.layer.clear();assert.equal(s.scene.children.length,0);
});
test('overlay render restores renderer state on an error and viewport resizing updates projection',t=>{
 const s=setup(t);s.layer.add('other','A message',0);s.frame();s.win.innerWidth=400;s.win.innerHeight=300;s.frame(16);assert.equal(s.view.right,400);assert.equal(s.view.top,300);
 s.renderer.render=()=>{throw Error('GPU error');};assert.throws(()=>s.layer.render(s.renderer),/GPU error/);assert.equal(s.renderer.autoClear,true);
});
