import test from 'node:test';
import assert from 'node:assert/strict';
import {PerspectiveCamera,TOUCH} from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {attachCameraZoom} from '../epikblox-blank/public/camera-zoom.js';

function setup(t,distance=14) {
  const view=Object.assign(new EventTarget(),{innerHeight:800});
  const doc=Object.assign(new EventTarget(),{defaultView:view,pointerLockElement:null});
  const canvas=Object.assign(new EventTarget(),{
    ownerDocument:doc,style:{},clientHeight:800,clientWidth:1200,
    getRootNode:()=>doc,setPointerCapture(){},releasePointerCapture(){}
  });
  const camera=new PerspectiveCamera();camera.position.set(0,0,distance);
  const controls=new OrbitControls(camera,canvas);
  controls.minDistance=.05;controls.maxDistance=160;controls.enablePan=false;
  controls.touches={ONE:TOUCH.ROTATE,TWO:null};
  const detach=attachCameraZoom(canvas,camera,controls);
  t.after(()=>{detach();controls.dispose();});
  function send(type,props={},target=canvas) {
    const event=new Event(type,{cancelable:true});
    Object.assign(event,props);
    Object.defineProperty(event,'target',{value:target});
    view.dispatchEvent(event);doc.dispatchEvent(event);
    if(!event.defaultPrevented||type!=='wheel')target.dispatchEvent(event);
    return event;
  }
  const touch=(type,id,x,y=100)=>send(type,{pointerType:'touch',pointerId:id,clientX:x,clientY:y,pageX:x,pageY:y});
  const wheel=(deltaY,deltaMode=0,target=canvas)=>send('wheel',{deltaY,deltaMode,clientX:0,clientY:0},target);
  return {camera,controls,doc,view,canvas,touch,wheel,detach,distance:()=>camera.position.distanceTo(controls.target)};
}
const near=(a,b)=>assert(Math.abs(a-b)<1e-8,`${a} != ${b}`);

test('wheel zooms in and out once, with pixel, line and page deltas',t=>{
  const s=setup(t);
  assert(s.wheel(-100).defaultPrevented);assert(s.distance()<14);
  s.wheel(100);near(s.distance(),14);
  s.wheel(-1,1);assert(s.distance()<14);
  s.wheel(1,1);near(s.distance(),14);
  s.wheel(1,2);assert(s.distance()>14);
});

test('wheel works while pointer locked and leaves menu scrolling alone',t=>{
  const s=setup(t),menu=new EventTarget();
  assert(!s.wheel(-100,0,menu).defaultPrevented);near(s.distance(),14);
  s.doc.pointerLockElement=s.canvas;
  s.wheel(-100,0,menu);assert(s.distance()<14);
  for(let i=0;i<30;i++)s.wheel(-100);
  near(s.distance(),.05);s.wheel(100);near(s.distance(),3);
});

test('two fingers zoom without rotating or changing the camera target',t=>{
  const s=setup(t),target=s.controls.target.clone();
  s.touch('pointerdown',1,100);s.touch('pointerdown',2,200);
  s.touch('pointermove',2,300);near(s.distance(),7);
  near(s.camera.position.x,0);assert(s.controls.target.equals(target));
  s.touch('pointermove',2,200);near(s.distance(),14);
});

test('touch can enter first person and zoom back out with one reverse movement',t=>{
  const s=setup(t,1.6);
  s.touch('pointerdown',1,100);s.touch('pointerdown',2,200);
  s.touch('pointermove',2,225);near(s.distance(),.05);
  s.touch('pointermove',2,220);near(s.distance(),3);
});

test('ending or cancelling a pinch restores one-finger rotation',t=>{
  const s=setup(t);
  s.touch('pointerdown',1,100);s.touch('pointerdown',2,200);
  s.touch('pointermove',2,300);near(s.distance(),7);
  s.touch('pointercancel',2,300);
  s.touch('pointermove',1,150);near(s.distance(),7);
  assert(Math.abs(s.camera.position.x)>1);
  s.touch('pointerup',1,150);
  s.touch('pointerdown',3,200);s.touch('pointerdown',4,200);
  s.touch('pointermove',4,250);near(s.distance(),7);
});

test('zoom stays bounded and ignores disabled controls and disposed listeners',t=>{
  const s=setup(t);
  for(let i=0;i<40;i++)s.wheel(500);
  near(s.distance(),160);
  s.controls.enabled=false;s.wheel(-100);near(s.distance(),160);
  s.controls.enabled=true;
  s.touch('pointerdown',1,100);s.touch('pointerdown',2,200);
  s.view.dispatchEvent(new Event('blur'));
  s.touch('pointermove',2,300);near(s.distance(),160);
  s.detach();s.wheel(-100);near(s.distance(),160*Math.pow(.95,1));
});
