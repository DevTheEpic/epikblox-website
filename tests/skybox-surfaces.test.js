import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {cubeFromCross} from '../epikblox-blank/public/day-night-sky.js';
import {applySurfaceMaterial,surfaceHeightGLSL,STUD_PROFILE} from '../epikblox-blank/public/surface-shader.js';
import {addMap} from '../epikblox-blank/public/map.js';
import {buildWorldToMap,newBuildWorld} from '../src/build-model.js';
import {partGeometry} from '../src/build-geometry.js';
import {createStudLetterTexture} from '../epikblox-blank/public/stud-letter.js';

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
 assert.match(shader.fragmentShader,/epikBrickHeight\(vBumpMapUv/);material.dispose();
});
test('round studs keep a thicker outline than the bevel and leave a gap beyond the longest base shadow',()=>{
 assert.ok(STUD_PROFILE.outline>STUD_PROFILE.bevel);
 assert.ok(STUD_PROFILE.radius+STUD_PROFILE.shadowLength+STUD_PROFILE.outline<.5,'shadow and outline must fit inside a stud cell');
 const studs=applySurfaceMaterial(new T.MeshPhongMaterial(),new T.Texture(),new T.Texture(),'studs');
 const inlets=applySurfaceMaterial(new T.MeshPhongMaterial(),new T.Texture(),new T.Texture(),'inlets');
 assert.equal(studs.defines.EPIK_ROUND_STUDS,1);assert.equal(inlets.defines?.EPIK_ROUND_STUDS,undefined);
 assert.notEqual(studs.customProgramCacheKey(),inlets.customProgramCacheKey());
 const shader={fragmentShader:T.ShaderLib.phong.fragmentShader};studs.onBeforeCompile(shader);
 assert.match(shader.fragmentShader,/epikStudHeight\(uv\*vec2\(2\.0,4\.0\)\)/);
 assert.match(shader.fragmentShader,/epikStudShadow\(epikStudUv,-vViewPosition,directionalLights\[0\]\.direction\)/);
 studs.dispose();inlets.dispose();
});
test('the standard B has a straight stem, one connected glyph and exactly two open counters',()=>{
 const texture=createStudLetterTexture(),{data,width,height}=texture.image;
 assert.equal(width,64);assert.equal(height,64);assert.equal(data.length,width*height);
 assert.equal(texture,createStudLetterTexture(),'all parts use the same letter field');
 const seen=new Set(),components=[];
 for(let start=0;start<data.length;start++){
  if(seen.has(start))continue;
  const filled=data[start]<128,queue=[start];seen.add(start);
  for(let i=0;i<queue.length;i++){
   const n=queue[i],x=n%width,y=Math.floor(n/width);
   for(const [a,b] of [[x-1,y],[x+1,y],[x,y-1],[x,y+1]]){
    const next=b*width+a;
    if(a<0||a>=width||b<0||b>=height||seen.has(next)||(data[next]<128)!==filled)continue;
    seen.add(next);queue.push(next);
   }
  }
  components.push({filled,edge:queue.some(n=>n%width===0||n%width===width-1||n<width||n>=width*(height-1))});
 }
 assert.equal(components.filter(c=>c.filled).length,1);
 assert.equal(components.filter(c=>!c.filled&&!c.edge).length,2);
 const left=[];
 for(let y=26;y<=37;y++)left.push(Array.from({length:width},(_,x)=>x).find(x=>data[y*width+x]<128));
 assert.equal(new Set(left).size,1,'the left side stays vertical through the middle of the B');
 const material=applySurfaceMaterial(new T.MeshPhongMaterial(),new T.Texture(),new T.Texture()),shader={fragmentShader:T.ShaderLib.phong.fragmentShader};
 material.onBeforeCompile(shader);assert.equal(shader.uniforms.epikLetterField.value,texture);material.dispose();
});
test('the editable Build baseplate and published map use identical stud density and surface types',async t=>{
 t.mock.method(T.ImageLoader.prototype,'loadAsync',async()=>({width:128,height:1024}));
 const previousDocument=globalThis.document,previousFrame=globalThis.requestAnimationFrame;
 globalThis.document={createElement:()=>({getContext:()=>({drawImage(){}})})};globalThis.requestAnimationFrame=fn=>fn();
 let view;
 try{
  const world=newBuildWorld(),map=buildWorldToMap(world),scene=new T.Scene();view=await addMap(scene,map);
  const top=view.meshes.find(mesh=>mesh.material.defines?.EPIK_ROUND_STUDS===1),bottom=view.meshes.find(mesh=>mesh.material.map&&!mesh.material.defines?.EPIK_ROUND_STUDS);
  assert.ok(top&&bottom,'both Build surface kinds must reach the published renderer');
  assert.equal(top.material.bumpScale,.55);assert.equal(bottom.material.bumpScale,.12);
  const geometry=partGeometry(world.parts[0]),uv=geometry.attributes.uv;
  for(const face of [2,3]){
   const us=[],vs=[];for(let i=face*4;i<face*4+4;i++){us.push(uv.getX(i)*2);vs.push(uv.getY(i)*4);}
   assert.equal(Math.max(...us)-Math.min(...us),world.parts[0].s[0]);assert.equal(Math.max(...vs)-Math.min(...vs),world.parts[0].s[2]);
  }
  geometry.dispose();
 }finally{for(const mesh of view?.meshes||[]){mesh.geometry.dispose();mesh.material.dispose();}globalThis.document=previousDocument;globalThis.requestAnimationFrame=previousFrame;}
});
