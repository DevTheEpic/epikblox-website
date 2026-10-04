import test from "node:test";
import assert from "node:assert/strict";
import {RENDER_DISTANCES,savedLevel,shadowSettings} from "../epikblox-blank/public/render-distance.js";

test("the normal level keeps the original shadow setup",()=>{
  const s=shadowSettings(RENDER_DISTANCES[0],8192);
  assert.equal(s.half,32);
  assert.equal(s.size,2048);
  assert.equal(s.offset,142);
  assert.equal(s.far,300);
  assert.ok(Math.abs(s.bias+0.0002)<1e-9);
  assert.ok(Math.abs(s.normalBias-0.05)<1e-9);
});

test("farther levels widen the shadow area and the sun depth range",()=>{
  let previous=0;
  for(const level of RENDER_DISTANCES) {
    const s=shadowSettings(level,8192);
    assert.ok(s.half>previous);
    assert.ok(s.far>s.offset*2);
    previous=s.half;
  }
});

test("shadow map size never exceeds what the GPU supports",()=>{
  for(const level of RENDER_DISTANCES)assert.ok(shadowSettings(level,2048).size<=2048);
});

test("the saved level falls back to normal when storage is missing or broken",()=>{
  assert.equal(savedLevel(undefined),0);
  assert.equal(savedLevel({getItem(){throw new Error("blocked");}}),0);
  assert.equal(savedLevel({getItem:()=>"Far"}),1);
  assert.equal(savedLevel({getItem:()=>"nonsense"}),0);
});
