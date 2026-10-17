import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {WebGLAnimation} from 'three/src/renderers/webgl/WebGLAnimation.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {createGameRenderLoop,enterPlayerCamera} from '../epikblox-blank/public/game-render-loop.js';
import {createTerrainWater} from '../epikblox-blank/public/terrain-water.js';

function frames(){
  const pending=new Map();let id=0,time=0;
  const animation=WebGLAnimation();animation.setContext({requestAnimationFrame(fn){pending.set(++id,fn);return id;},cancelAnimationFrame(id){pending.delete(id);}});
  const renderer={autoClear:true,setRenderTarget(){},setAnimationLoop(fn){animation.setAnimationLoop(fn);fn?animation.start():animation.stop();}};
  return {renderer,step(){const next=pending.entries().next().value;assert.ok(next,'another frame must be scheduled');pending.delete(next[0]);next[1](time+=16);},get pending(){return pending.size;}};
}
test('a loading render error cannot stop the actual Three animation scheduler before welcome',()=>{
  const f=frames(),errors=[];let screen='loading',attempts=0;
  const loop=createGameRenderLoop(f.renderer,{onError:error=>errors.push(error.message)});
  loop.start(()=>{screen='overhead';if(++attempts===1)throw Error('temporary reflection error');});
  f.step();assert.equal(f.pending,1);assert.deepEqual(errors,['temporary reflection error']);
  loop.start(()=>{screen='player';});f.step();f.step();assert.equal(screen,'player');assert.equal(f.pending,1);loop.stop();
});
test('persistent render failure exposes recovery instead of leaving a frozen overhead picture',()=>{
  const f=frames();let fatal=0;
  const loop=createGameRenderLoop(f.renderer,{onError(){},onFatal(){fatal++;}});
  loop.start(()=>{throw Error('broken graphics');});for(let i=0;i<8&&f.pending;i++)f.step();
  assert.equal(fatal,1);loop.stop();assert.equal(f.pending,0);
});
test('welcome restores a normal orbit at the actual terrain spawn and keeps camera rotation usable',()=>{
  const doc=Object.assign(new EventTarget(),{defaultView:new EventTarget()}),canvas=Object.assign(new EventTarget(),{style:{},ownerDocument:doc,getRootNode:()=>doc});
  const camera=new T.PerspectiveCamera(),controls=new OrbitControls(camera,canvas),player=new T.Group();
  try{
    player.position.set(-48,20.6,56);const head=new T.Vector3(0,5.5,0);
    camera.position.set(-48,65,56);camera.lookAt(player.position);
    enterPlayerCamera(camera,controls,player,head);
    assert.ok(controls.target.distanceTo(new T.Vector3(-48,26.1,56))<1e-8);
    const offset=camera.position.clone().sub(controls.target);
    assert.ok(Math.abs(offset.y-4)<1e-8);assert.ok(Math.abs(offset.z+14)<1e-8);assert.ok(controls.getPolarAngle()>.9);
    const before=camera.position.clone();camera.position.x+=4;controls.update();assert.notDeepEqual(camera.position.toArray(),before.toArray());
  }finally{controls.dispose();}
});
test('failed water reflections restore the main target and cannot freeze the loading camera',async t=>{
  t.mock.method(T.TextureLoader.prototype,'loadAsync',async()=>new T.Texture());t.mock.method(console,'warn',()=>{});
  const terrain={origin:[0,0],cell:4,columns:1,rows:1,waterLevel:0,bottom:-8,heights:[-6,-6,-6,-6],materials:['sand']};
  const scene=new T.Scene(),water=createTerrainWater(terrain),camera=new T.PerspectiveCamera();scene.add(water.mesh);
  camera.position.set(0,10,8);camera.lookAt(0,0,0);scene.updateMatrixWorld();camera.updateMatrixWorld();
  const original={},background=new T.Color('red');scene.background=background;let target=original,renders=0;
  const renderer={autoClear:true,xr:{enabled:true},shadowMap:{autoUpdate:true},state:{buffers:{depth:{setMask(){}}}},getDrawingBufferSize:v=>v.set(1024,768),getRenderTarget:()=>target,setRenderTarget:value=>{target=value;},render(){renders++;throw Error('GPU reflection failure');}};
  try{
    assert.doesNotThrow(()=>water.mesh.onBeforeRender(renderer,scene,camera));assert.equal(renders,1);
    assert.equal(target,original);assert.equal(renderer.xr.enabled,true);assert.equal(renderer.shadowMap.autoUpdate,true);assert.equal(water.mesh.visible,true);assert.equal(scene.background,background);
    assert.equal(water.mesh.material.uniforms.reflected.value,0);
    water.update(1);water.mesh.onBeforeRender(renderer,scene,camera);assert.equal(renders,1,'failed reflection stays disabled while base water can render');
  }finally{water.dispose();}
});
