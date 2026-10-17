import test from 'node:test';
import assert from 'node:assert/strict';
import {createGameRenderLoop} from '../epikblox-blank/public/game-render-loop.js';

function fixture(){
  const page=Object.assign(new EventTarget(),{hidden:false,focused:true,hasFocus(){return this.focused;}}),surface=new EventTarget();
  let draw=null;
  const renderer={setAnimationLoop(fn){draw=fn;},setRenderTarget(){}};
  return {page,surface,renderer,step(now){draw?.(now);},get scheduled(){return !!draw;}};
}
test('144Hz display does at most 60 expensive frames per second while fixed physics keeps pace',()=>{
  const f=fixture();let frames=0,steps=0,remaining=0,previous=0;
  const loop=createGameRenderLoop(f.renderer,{document:f.page,window:f.surface});
  loop.start(now=>{frames++;remaining+=(now-previous)/1000;previous=now;while(remaining>=1/60-.000001){steps++;remaining-=1/60;}});
  for(let n=0;n<=144;n++)f.step(n*1000/144);
  assert.ok(frames>=59&&frames<=61,'rendering stays around 60fps');assert.equal(steps,60);
  loop.stop();
});
test('hidden game stops scheduling, then resumes and releases visibility listeners on stop',()=>{
  const f=fixture();let frames=0;
  const loop=createGameRenderLoop(f.renderer,{document:f.page,window:f.surface});loop.start(()=>frames++);f.step(0);
  f.page.hidden=true;f.page.dispatchEvent(new Event('visibilitychange'));assert.equal(f.scheduled,false);f.step(1000);assert.equal(frames,1);
  f.page.hidden=false;f.page.dispatchEvent(new Event('visibilitychange'));assert.equal(f.scheduled,true);f.step(1500);assert.equal(frames,2);
  loop.stop();f.page.dispatchEvent(new Event('visibilitychange'));assert.equal(f.scheduled,false);
});
test('unfocused visible game reduces render work and focus restores the foreground budget',()=>{
  const f=fixture();let frames=0;f.page.focused=false;
  const loop=createGameRenderLoop(f.renderer,{document:f.page,window:f.surface});loop.start(()=>frames++);
  for(let n=0;n<=144;n++)f.step(n*1000/144);assert.ok(frames<=16);
  const old=frames;f.page.focused=true;f.surface.dispatchEvent(new Event('focus'));
  for(let n=145;n<=288;n++)f.step(n*1000/144);assert.ok(frames-old>=59);
  loop.stop();
});
