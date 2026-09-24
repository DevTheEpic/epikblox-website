import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {createClassicSky,SUN_DISC_FRACTION} from '../epikblox-blank/public/classic-sky.js';

test('sun is smaller and softer than the previous version and its flare follows its visible screen size',async t=>{
  t.mock.method(T.TextureLoader.prototype,'loadAsync',async()=>new T.Texture());
  const camera=new T.PerspectiveCamera(70,16/9,.1,1000),scene=new T.Scene(),world=new T.Scene();
  const direction=new T.Vector3(0,.4,-1).normalize();camera.lookAt(direction);camera.updateMatrixWorld();
  let height=720;const renderer={getDrawingBufferSize:v=>v.set(height*16/9,height)};
  const sky=await createClassicSky(scene,camera,renderer,direction,world);
  const oldDiameter=2*700*Math.tan(T.MathUtils.degToRad(10))*2;
  assert(Math.abs(sky.sun.scale.x-oldDiameter*.625)<1e-6);
  assert.equal(sky.sun.material.opacity,.88);
  const expected=sky.sun.scale.x*SUN_DISC_FRACTION*camera.projectionMatrix.elements[5]*height/(2*700);
  assert(Math.abs(sky.rays.size-expected)<1e-6);assert.equal(sky.rays.distance,0);
  const initial=sky.rays.size;height=1440;sky.update();assert(Math.abs(sky.rays.size-initial*2)<1e-6);
  camera.fov=90;camera.updateProjectionMatrix();sky.update();assert(sky.rays.size<initial*2);
  assert.equal(sky.sun.material.alphaMap.colorSpace,T.NoColorSpace);
  camera.lookAt(direction.clone().negate());camera.updateMatrixWorld();sky.update();assert.equal(sky.rays.size,0);
  sky.update(new T.Vector3(0,-1,0));assert.equal(sky.sun.visible,false);assert.equal(sky.flare.visible,false);
  sky.dispose();assert.equal(scene.children.length,0);assert.equal(world.children.length,0);
});
