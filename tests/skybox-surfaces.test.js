import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {cubeFromCross} from '../epikblox-blank/public/day-night-sky.js';
import {applySurfaceMaterial,surfaceColorGLSL} from '../epikblox-blank/public/surface-shader.js';
import {createSurfaceTexture} from '../epikblox-blank/public/surface-atlas.js';
import {addMap} from '../epikblox-blank/public/map.js';
import {buildWorldToMap,newBuildWorld} from '../src/build-model.js';
import {partGeometry} from '../src/build-geometry.js';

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
test('the supplied strip colors render without procedural shadows, relief, outlines, or shine',()=>{
 for(const kind of ['studs','inlets']){
  const texture=new T.Texture(),material=applySurfaceMaterial(new T.MeshPhongMaterial({bumpMap:new T.Texture(),bumpScale:.15}),texture,kind);
  assert.equal(material.map,texture);assert.equal(material.bumpMap,null);assert.equal(material.bumpScale,0);
  assert.equal(material.shininess,0);assert.equal(material.specular.getHex(),0);
  const shader={fragmentShader:T.ShaderLib.phong.fragmentShader};material.onBeforeCompile(shader);
  assert.match(shader.fragmentShader,/epikSurfaceColor\(diffuseColor.rgb,map,vMapUv\)/);
  assert.doesNotMatch(shader.fragmentShader,/epikStudShadow|epikBrickHeight|epikSquareInk|epikLetterField|epikStudLetter/);
  material.dispose();texture.dispose();
 }
 assert.match(surfaceColorGLSL,/texture2D\(tex,uv\).rgb\*2.0/);
});
test('the odd-width five-band upload crops the same studs and inlets for maps and avatars',()=>{
 const previous=globalThis.document,draws=[];
 globalThis.document={createElement:()=>({getContext:()=>({drawImage:(...args)=>draws.push(args.slice(1))})})};
 try{
  const image={width:201,height:2048};
  for(const section of [0,1]){
   const map=createSurfaceTexture(image,section),avatar=createSurfaceTexture(image,section,{cell:true});
   assert.equal(map.image.width/map.image.height,.5);assert.equal(avatar.image.width,avatar.image.height);
   assert.equal(map.minFilter,T.LinearMipmapLinearFilter);assert.equal(map.wrapS,T.RepeatWrapping);
   assert.deepEqual(draws.at(-2).slice(0,4),[0,section*409.6,201,409.6]);
   assert.deepEqual(draws.at(-1).slice(0,4),[0,section*409.6,100.5,102.4]);
   map.dispose();avatar.dispose();
  }
 }finally{globalThis.document=previous;}
});
test('the editable Build baseplate and published map use identical stud density and surface types',async t=>{
 t.mock.method(T.ImageLoader.prototype,'loadAsync',async()=>({width:201,height:2048}));
 const previousDocument=globalThis.document,previousFrame=globalThis.requestAnimationFrame;
 globalThis.document={createElement:()=>({getContext:()=>({drawImage(){}})})};globalThis.requestAnimationFrame=fn=>fn();
 let view;
 try{
  const world=newBuildWorld(),map=buildWorldToMap(world),scene=new T.Scene();view=await addMap(scene,map);
  const top=view.meshes.find(mesh=>mesh.material.userData.surfaceKind==='studs'),bottom=view.meshes.find(mesh=>mesh.material.userData.surfaceKind==='inlets');
  assert.ok(top&&bottom,'both Build surface kinds must reach the published renderer');
  assert.equal(top.material.bumpMap,null);assert.equal(bottom.material.bumpMap,null);
  const geometry=partGeometry(world.parts[0]),uv=geometry.attributes.uv;
  for(const face of [2,3]){
   const us=[],vs=[];for(let i=face*4;i<face*4+4;i++){us.push(uv.getX(i)*2);vs.push(uv.getY(i)*4);}
   assert.equal(Math.max(...us)-Math.min(...us),world.parts[0].s[0]);assert.equal(Math.max(...vs)-Math.min(...vs),world.parts[0].s[2]);
  }
  geometry.dispose();
 }finally{for(const mesh of view?.meshes||[]){mesh.geometry.dispose();mesh.material.dispose();}globalThis.document=previousDocument;globalThis.requestAnimationFrame=previousFrame;}
});
