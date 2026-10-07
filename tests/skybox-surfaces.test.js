import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {cubeFromCross} from '../epikblox-blank/public/day-night-sky.js';
import {applySurfaceMaterial,surfaceHeightGLSL} from '../epikblox-blank/public/surface-shader.js';

test('irregular classic sky atlas crops every cube face inside its opaque region, without mipmap padding bleed',()=>{
 const previous=globalThis.document,draws=[];globalThis.document={createElement:()=>({getContext:()=>({drawImage:(...args)=>draws.push(args.slice(1,5))})})};
 try{
  const cube=cubeFromCross({width:1023,height:766},{classic:true});
  assert.equal(cube.images.length,6);assert.equal(cube.generateMipmaps,false);assert.equal(cube.minFilter,T.LinearFilter);
  for(const [x,y,w,h] of draws){assert.ok(w>0&&h>0);assert.ok(x>=0&&y>=0&&x+w<=1023&&y+h<=766);}
  for(const index of [2,3]){const [x,,w]=draws[index];assert.ok(x>=512&&x+w<=768,'top and bottom stay inside the opaque center column');}
  assert.ok(draws[2][1]+draws[2][3]<255);assert.ok(draws[3][1]>510);cube.dispose();
 }finally{globalThis.document=previous;}
});
test('surface ink is diffuse and independent of shadows/reflections; relief discards background grain',()=>{
 const material=applySurfaceMaterial(new T.MeshPhongMaterial(),new T.Texture(),new T.Texture()),shader={fragmentShader:T.ShaderLib.phong.fragmentShader};
 material.onBeforeCompile(shader);assert.notEqual(material.map,material.bumpMap);assert.match(shader.fragmentShader,/diffuseColor.rgb=epikSurfaceInk/);
 const ink=surfaceHeightGLSL.slice(surfaceHeightGLSL.indexOf('vec3 epikSurfaceInk'));assert.doesNotMatch(ink,/shadow|reflect|light/i);assert.match(surfaceHeightGLSL,/h>\.43&&h<\.57\)return \.5/);
 assert.match(shader.fragmentShader,/epikSurfaceHeight\(bumpMap,vBumpMapUv/);material.dispose();
});
