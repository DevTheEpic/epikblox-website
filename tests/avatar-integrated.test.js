import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createAvatarSurfaces,withAvatarDetails} from '../epikblox-blank/public/avatar-surfaces.js';
import {createWorldColors} from '../epikblox-blank/public/world-colors.js';

test('real six-part avatar retains skinning and draws artwork without added meshes',async t=>{
 t.mock.method(T.ImageLoader.prototype,'loadAsync',async()=>({width:201,height:2048}));
 t.mock.method(T.TextureLoader.prototype,'loadAsync',async url=>new T.Texture({width:url.includes('Logo')?2172:256,height:url.includes('Logo')?724:256}));
 const previous=globalThis.document;
 globalThis.document={createElement:()=>({getContext:()=>({drawImage(){}})})};
 try{
  const b=await readFile(new URL('../src/Avatar-2008.glb',import.meta.url));
  const gltf=await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'');
  const model=gltf.scene,parts={},geometries=[];
  model.traverse(part=>{if(part.isMesh){parts[part.name.toLowerCase().replace(/[^a-z]/g,'')]=part;part.material=new T.MeshPhongMaterial({color:0xffcc00});}});
  const original=new Map(Object.values(parts).map(p=>[p,p.geometry]));
  const add=await createAvatarSurfaces();add(model,parts,geometries);
  assert.equal(geometries.length,6);
  let meshes=0;model.traverse(p=>{if(p.isMesh)meshes++;});assert.equal(meshes,6);
  for(const part of Object.values(parts)){
   assert.notEqual(part.geometry,original.get(part));
   assert.deepEqual(part.geometry.attributes.skinIndex.array,original.get(part).attributes.skinIndex.array);
   assert.deepEqual(part.geometry.attributes.skinWeight.array,original.get(part).attributes.skinWeight.array);
   for(const n of part.geometry.attributes.epikBodyPosition.array)assert(Number.isFinite(n)&&Math.abs(n)<=.501);
   assert.equal(part.material.transparent,false);assert.equal(part.material.polygonOffset,false);
   part.material.color.set(0x00ff00);assert.equal(part.material.color.getHex(),0x00ff00);
  }
  add(model,parts,geometries);assert.equal(geometries.length,6);
  const attributes=parts.head.geometry.attributes.epikBodyPosition.array.slice();
  const mixer=new T.AnimationMixer(model);mixer.clipAction(gltf.animations.find(c=>c.name==='Walk')).play();mixer.update(.3);
  assert.deepEqual(parts.head.geometry.attributes.epikBodyPosition.array,attributes,'artwork coordinates must remain attached to animated vertices');
  const scene=new T.Scene();scene.add(model);createWorldColors()(scene);
  const shader={uniforms:{},vertexShader:T.ShaderLib.phong.vertexShader,fragmentShader:T.ShaderLib.phong.fragmentShader};
  parts.head.material.onBeforeCompile(shader,{});
  assert.equal(shader.uniforms.epikBodyKind.value,1);assert(shader.uniforms.epikFace.value.isTexture);
  assert.doesNotMatch(shader.fragmentShader,/epikSurfaceRelief|epikStudShadow/);assert.match(shader.fragmentShader,/specularStrength=0.0/);
  assert(shader.uniforms.epikWorldSaturation);assert.match(shader.vertexShader,/vEpikBodyPosition = epikBodyPosition/);
  assert.match(shader.fragmentShader,/mix\(diffuseColor.rgb,ink.rgb,ink.a\)/);
  const replacement=new T.MeshPhongMaterial({color:0x999999});replacement.onBeforeCompile=s=>{s.uniforms.customMaterial={value:1};};replacement.customProgramCacheKey=()=> 'custom';
  const head=withAvatarDetails(parts.head,replacement),torso=withAvatarDetails(parts.torso,replacement);
  assert.notEqual(head,torso);assert.notEqual(head,replacement);
  const a={uniforms:{},vertexShader:T.ShaderLib.phong.vertexShader,fragmentShader:T.ShaderLib.phong.fragmentShader};torso.onBeforeCompile(a,{});
  assert.equal(a.uniforms.epikBodyKind.value,2);assert.equal(a.uniforms.customMaterial.value,1);
  assert.equal(a.uniforms.epikLogoSize.value.x,.52);
  for(const [name,xs] of [['rightarm',[217,85,151,19,217,217]],['leftleg',[308,440,506,374,308,308]]]){
    const materialShader={uniforms:{},vertexShader:T.ShaderLib.phong.vertexShader,fragmentShader:T.ShaderLib.phong.fragmentShader};parts[name].material.onBeforeCompile(materialShader,{});
    assert.deepEqual(materialShader.uniforms.epikRects.value.map(r=>r.x),xs);assert.equal(materialShader.uniforms.epikRects.value[5].y,485);
    assert.match(materialShader.fragmentShader,/r.x \+ 0.5/);assert.equal(parts[name].material.transparent,false);
  }
  assert.equal(replacement.map,null);head.dispose();torso.dispose();
 }finally{globalThis.document=previous;}
});
