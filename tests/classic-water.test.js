import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {readFile} from 'node:fs/promises';
import {waterFrameAt,waterShadingPixels,waterSoftwareFrame,loadWaterNormals,waterUniforms,animateWaterMaterial} from '../epikblox-blank/public/classic-water.js';
import {decodePNG} from '../src/clothing-png.js';
import {createHash} from 'node:crypto';
import {withAvatarDetails,createAvatarSurfaces} from '../epikblox-blank/public/avatar-surfaces.js';
import {createTerrainWater} from '../epikblox-blank/public/terrain-water.js';

test('all 25 documented original frames animate and interpolate across the loop boundary',async()=>{
 const manifest=JSON.parse(await readFile(new URL('../epikblox-blank/public/textures/2013/water-sources.json',import.meta.url)));
 assert.equal(manifest.frames.length,25);assert(manifest.frames.every(f=>f.url.includes('/2013/')&&/^[a-f0-9]{64}$/.test(f.sha256)));
 assert.deepEqual(waterFrameAt(0),{first:0,next:1,mix:0});
 const boundary=waterFrameAt(24.5/12);assert.equal(boundary.first,24);assert.equal(boundary.next,0);assert(Math.abs(boundary.mix-.5)<1e-10);
 assert.deepEqual(waterFrameAt(25/12),{first:0,next:1,mix:0});
 const png=await readFile(new URL('../epikblox-blank/public/textures/2013/water-normal-atlas.png',import.meta.url));
 assert.equal(png.readUInt32BE(16),650);assert.equal(png.readUInt32BE(20),650);
});

test('the Chromebook fallback shades all original frames without changing their alpha or adding a color tint',async()=>{
 const atlas=await decodePNG(new Uint8Array(await readFile(new URL('../epikblox-blank/public/textures/2013/water-normal-atlas.png',import.meta.url))));
 const hashes=new Set();
 for(let frame=0;frame<25;frame++){
  const pixels=waterShadingPixels(atlas.pixels,650,frame);assert.equal(pixels.length,128*128*4);
  hashes.add(createHash('sha256').update(pixels).digest('hex'));
  for(let i=0;i<pixels.length;i+=4){assert.equal(pixels[i],pixels[i+1]);assert.equal(pixels[i],pixels[i+2]);assert.equal(pixels[i+3],255);}
 }
 assert.equal(hashes.size,25,'Water must move rather than reuse one static diffuse texture');
 const previous=globalThis.document;
 globalThis.document={createElement:()=>({getContext:()=>({drawImage(){},getImageData:()=>({data:atlas.pixels}),createImageData:()=>({data:new Uint8ClampedArray(128*128*4)}),putImageData(){}})})};
 try{
  const texture={image:{width:650,height:650}},first=waterSoftwareFrame(texture,0);
  assert.equal(waterSoftwareFrame(texture,.01).image,first.image);
  assert.notEqual(waterSoftwareFrame(texture,1/12).image,first.image);
  assert.equal(waterSoftwareFrame(texture,25/12).image,first.image,'The loop reuses its cached frames');
 }finally{globalThis.document=previous;}
});

test('cloned Water avatars use the standard opaque shader and cached original normal frames',async t=>{
 t.mock.method(T.TextureLoader.prototype,'loadAsync',async()=>new T.Texture({width:650,height:650}));
 const previous=globalThis.document,draws=[];
 globalThis.document={createElement:()=>({getContext:()=>({drawImage(...args){draws.push(args);}})})};
 try{
  const atlas=await loadWaterNormals(),material=animateWaterMaterial(new T.MeshPhongMaterial({normalMap:atlas,color:'#f5cd30'})),part=new T.Mesh(new T.BoxGeometry(),material);
  const copy=withAvatarDetails(part,material),shader={uniforms:{},fragmentShader:'#include <normal_fragment_maps>'};
  copy.onBeforeCompile(shader);copy.onBeforeRender();
  assert.equal(copy.color.getHex(),material.color.getHex());assert.equal(copy.opacity,1);assert.equal(copy.transparent,false);
  assert.equal(copy.onBeforeRender.epikWaterAtlas,atlas);assert.equal(copy.normalMap.image.width,128);
  assert.equal(copy.normalMap.generateMipmaps,false);assert.equal(copy.normalMap.wrapS,T.RepeatWrapping);
  assert.equal(material.normalMap,atlas,'A cloned avatar updates its own material');
  assert.equal(shader.fragmentShader,'#include <normal_fragment_maps>','Water must not replace the device-compatible normal shader');
  assert.equal(copy.onBeforeRender,material.onBeforeRender);assert(draws.length);
 }finally{globalThis.document=previous;}
});

test('terrain receives the shared atlas after Reflector cloning and its frame clock advances',async t=>{
 t.mock.method(T.TextureLoader.prototype,'loadAsync',async()=>new T.Texture({width:650,height:650}));
 const terrain={origin:[0,0],cell:4,columns:1,rows:1,waterLevel:0,bottom:-8,heights:[-6,-6,-6,-6],materials:['sand']};
 const water=createTerrainWater(terrain);try{
  await loadWaterNormals();const u=water.mesh.material.uniforms;
  assert.equal(u.epikWaterAtlas,waterUniforms().epikWaterAtlas);assert.equal(u.epikWaterReady.value,1);
  assert.equal(u.epikWaterTime,u.time);water.update(.5);assert.equal(u.epikWaterTime.value,.5);
 }finally{water.dispose();}
});


test('animated water still shades the studs and keeps face and clothing uniforms on a dressed body',async t=>{
 t.mock.method(T.ImageLoader.prototype,'loadAsync',async()=>({width:64,height:512}));
 t.mock.method(T.TextureLoader.prototype,'loadAsync',async()=>new T.Texture({width:256,height:256}));
 const previous=globalThis.document;globalThis.document={createElement:()=>({getContext:()=>({drawImage(){}})})};
 try{
  const root=new T.Group(),part=new T.Mesh(new T.BoxGeometry(2,2,1),new T.MeshPhongMaterial());root.add(part);
  (await createAvatarSurfaces())(root,{torso:part});
  const material=withAvatarDetails(part,animateWaterMaterial(new T.MeshPhongMaterial({normalMap:await loadWaterNormals()})));
  const shader={uniforms:{},vertexShader:T.ShaderLib.phong.vertexShader,fragmentShader:T.ShaderLib.phong.fragmentShader};material.onBeforeCompile(shader,{});
  assert(shader.uniforms.epikTop);assert(shader.uniforms.epikFace);assert(material.normalMap);assert.equal(material.opacity,1);
  assert(shader.fragmentShader.includes('normal=epikSurfaceRelief'));
  assert(shader.fragmentShader.indexOf('#include <normal_fragment_maps>')<shader.fragmentShader.indexOf('normal=epikSurfaceRelief'));assert(!shader.fragmentShader.includes('vec3 epikWaterNormal'));
  material.dispose();part.geometry.dispose();part.material.dispose();
 }finally{globalThis.document=previous;}
});
