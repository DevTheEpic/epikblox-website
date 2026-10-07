import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {cubeFromCross} from '../epikblox-blank/public/day-night-sky.js';
import {applySurfaceMaterial,surfaceHeightGLSL,STUD_PROFILE} from '../epikblox-blank/public/surface-shader.js';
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
test('the supplied artwork is sampled as diffuse color even without shadows or reflections',()=>{
 const material=applySurfaceMaterial(new T.MeshPhongMaterial(),new T.Texture(),new T.Texture()),shader={fragmentShader:T.ShaderLib.phong.fragmentShader};
 material.onBeforeCompile(shader);assert.match(shader.fragmentShader,/diffuseColor.rgb=epikSquareInk\(diffuseColor.rgb,map,vMapUv/);
 const ink=surfaceHeightGLSL.slice(surfaceHeightGLSL.indexOf('vec3 epikSurfaceInk'),surfaceHeightGLSL.indexOf('vec3 epikSquareInk'));
 assert.doesNotMatch(ink,/shadow|reflect|light/i);assert.match(ink,/texture2D\(tex,uv\)/);
 assert.doesNotMatch(shader.fragmentShader,/epikLetterField|epikStudLetter/,'the renderer must preserve the supplied B artwork');
 assert.match(shader.fragmentShader,/epikBrickHeight\(vBumpMapUv/);material.dispose();
});
test('square buttons have matte materials, legible outlines, and a gap beyond their longest base shadow',()=>{
 assert.ok(STUD_PROFILE.outline>STUD_PROFILE.bevel);
 assert.ok(STUD_PROFILE.halfWidth+STUD_PROFILE.shadowLength+.045<.5,'shadow and the widest outline must fit inside a stud cell');
 const studs=applySurfaceMaterial(new T.MeshPhongMaterial(),new T.Texture(),new T.Texture(),'studs');
 const inlets=applySurfaceMaterial(new T.MeshPhongMaterial(),new T.Texture(),new T.Texture(),'inlets');
 assert.equal(studs.defines.EPIK_SQUARE_STUDS,1);assert.equal(inlets.defines?.EPIK_SQUARE_STUDS,undefined);
 for(const material of [studs,inlets]){assert.equal(material.shininess,8);assert.equal(material.specular.getHex(),0x151515);}
 assert.notEqual(studs.customProgramCacheKey(),inlets.customProgramCacheKey());
 const shader={fragmentShader:T.ShaderLib.phong.fragmentShader};studs.onBeforeCompile(shader);
 assert.match(shader.fragmentShader,/epikStudHeight\(uv\*vec2\(2\.0,4\.0\)\)/);
 assert.match(shader.fragmentShader,/epikStudShadow\(epikStudUv,-vViewPosition,directionalLights\[0\]\.direction\)/);
 studs.dispose();inlets.dispose();
});
test('the editable Build baseplate and published map use identical stud density and surface types',async t=>{
 t.mock.method(T.ImageLoader.prototype,'loadAsync',async()=>({width:128,height:1024}));
 const previousDocument=globalThis.document,previousFrame=globalThis.requestAnimationFrame;
 globalThis.document={createElement:()=>({getContext:()=>({drawImage(){}})})};globalThis.requestAnimationFrame=fn=>fn();
 let view;
 try{
  const world=newBuildWorld(),map=buildWorldToMap(world),scene=new T.Scene();view=await addMap(scene,map);
  const top=view.meshes.find(mesh=>mesh.material.defines?.EPIK_SQUARE_STUDS===1),bottom=view.meshes.find(mesh=>mesh.material.map&&!mesh.material.defines?.EPIK_SQUARE_STUDS);
  assert.ok(top&&bottom,'both Build surface kinds must reach the published renderer');
  assert.equal(top.material.bumpScale,.15);assert.equal(bottom.material.bumpScale,.12);
  const geometry=partGeometry(world.parts[0]),uv=geometry.attributes.uv;
  for(const face of [2,3]){
   const us=[],vs=[];for(let i=face*4;i<face*4+4;i++){us.push(uv.getX(i)*2);vs.push(uv.getY(i)*4);}
   assert.equal(Math.max(...us)-Math.min(...us),world.parts[0].s[0]);assert.equal(Math.max(...vs)-Math.min(...vs),world.parts[0].s[2]);
  }
  geometry.dispose();
 }finally{for(const mesh of view?.meshes||[]){mesh.geometry.dispose();mesh.material.dispose();}globalThis.document=previousDocument;globalThis.requestAnimationFrame=previousFrame;}
});
