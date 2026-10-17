import test from 'node:test';
import assert from 'node:assert/strict';
import {createPreviewRenderLoop} from '../epikblox-blank/public/preview-render-loop.js';

function harness({continuous=true,software=false}={}){
 let time=0,id=0,draws=0;const pending=new Map();
 const loop=createPreviewRenderLoop(()=>{draws++;loop.invalidate();},{
  continuous:()=>continuous,software,clock:()=>time,
  requestFrame:callback=>{pending.set(++id,callback);return id;},cancelFrame:key=>pending.delete(key)
 });
 return {loop,get draws(){return draws;},get pending(){return pending.size;},
  frames(count,hz=144){for(let n=0;n<count;n++){time+=1000/hz;const callbacks=[...pending.values()];pending.clear();for(const callback of callbacks)callback(time);}}
 };
}

test('slow automatic rotation is capped even when controls invalidate during drawing',()=>{
 const h=harness();h.loop.invalidate();h.frames(144);
 assert.ok(h.draws>=25&&h.draws<=31,`144 Hz display rendered ${h.draws} times`);
 h.loop.dispose();assert.equal(h.pending,0);
});
test('static previews render only for changes and dragging remains responsive',()=>{
 const h=harness({continuous:false});h.loop.invalidate();h.frames(144);
 assert.equal(h.draws,1);assert.equal(h.pending,0);
 h.loop.setDragging(true);h.frames(1);assert.equal(h.draws,2);
 h.loop.invalidate();h.frames(1);assert.equal(h.draws,3);
});
test('hidden and offscreen previews stop completely until visible',()=>{
 const h=harness();h.loop.invalidate();h.frames(5);const before=h.draws;
 h.loop.setSuspended(true);assert.equal(h.pending,0);h.loop.invalidate();h.frames(144);
 assert.equal(h.draws,before);
 h.loop.setSuspended(false);h.frames(1);assert.equal(h.draws,before+1);
 h.loop.dispose();h.loop.invalidate();h.frames(144);assert.equal(h.draws,before+1);
});
test('software automatic previews stay bounded to ten frames per second',()=>{
 const h=harness({software:true});h.loop.invalidate();h.frames(144);
 assert.ok(h.draws<=11,`software preview rendered ${h.draws} times`);h.loop.dispose();
});
