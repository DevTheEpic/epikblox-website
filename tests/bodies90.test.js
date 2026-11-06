import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';import {Vector3,MeshPhongMaterial,Texture} from 'three';import {loadAvatarGLB} from '../src/avatar-svg.js';import {patchWorldSurfaces90} from '../src/surfaces90.js';import {patchAvatarSurfaces89} from '../src/avatar-fixes89.js';import {patchAvatarSurfaces86} from '../src/avatar-fixes86.js';import {applySurfaceMaterial} from '../epikblox-blank/public/surface-shader.js';import {decodePNG} from '../src/clothing-png.js';import {transform} from 'esbuild';
const read=p=>fs.readFile(new URL('../'+p,import.meta.url));const parts=g=>{const out={};g.scene.traverse(m=>{if(m.isMesh)out[m.name.toLowerCase().replace(/[^a-z]/g,'')]=m;});return out;};
test('release88 rounded topology is retained and only leg width changes in base2',async()=>{
 const old=parts(await loadAvatarGLB(await read('dist/assets/bodies88/base2.glb'))),next=parts(await loadAvatarGLB(await read('dist/assets/bodies90/base2.glb')));
 for(const [name,m] of Object.entries(next)){const a=old[name].geometry,b=m.geometry;assert.equal(a.attributes.position.count,b.attributes.position.count);assert.deepEqual([...a.index.array],[...b.index.array]);
  const p=a.attributes.position,q=b.attributes.position;for(let i=0;i<p.count;i++){assert.equal(p.getY(i),q.getY(i));assert.equal(p.getZ(i),q.getZ(i));if(!name.includes('leg'))assert.equal(p.getX(i),q.getX(i));}
  if(name.includes('leg')){b.computeBoundingBox();assert.ok(Math.abs(b.boundingBox.getSize(new Vector3()).x-1)<1e-5);assert.ok(b.attributes.position.count>1000);}
 }
});
test('R6 legs reach the middle without replacing their bevel geometry',async()=>{
 const p=parts(await loadAvatarGLB(await read('src/Avatar-2008.glb')));for(const name of ['leftleg','rightleg']){const g=p[name].geometry;g.computeBoundingBox();assert.ok(Math.abs(g.boundingBox.getSize(new Vector3()).x-1)<1e-6);assert.equal(g.attributes.position.count,132);const inner=name==='leftleg'?g.boundingBox.min.x:g.boundingBox.max.x;assert.ok(Math.abs(inner)<1e-6);assert.ok([...g.attributes.normal.array].some(v=>Math.abs(v)>.1&&Math.abs(v)<.9));}
});
test('current surface patch uses matching normals and remains idempotent',async()=>{
 const source=patchAvatarSurfaces89(patchAvatarSurfaces86((await read('qa/native86/game85.js')).toString()));const patched=patchWorldSurfaces90(source);await transform(patched);assert.equal(patchWorldSurfaces90(patched),patched);assert.ok(patched.includes('surfaceNormal'));assert.ok(patched.includes('Surfaces-E101.png?v=101'));assert.throws(()=>patchWorldSurfaces90('changed bundle'),/signature changed/);
 const map=new Texture(),normal=new Texture();map.userData.surfaceNormal=normal;const m=applySurfaceMaterial(new MeshPhongMaterial(),map);assert.equal(m.normalMap,normal);assert.ok(m.shininess>0);assert.ok(m.specular.r>0);assert.equal(m.bumpMap,null);
});
test('current client atlas pairs color and normals, with raised and recessed edges',async()=>{
 const atlas=await decodePNG(await read('dist/img/Surfaces-Roblox90.png'),{maxDimension:4096,maxPixels:2097152});assert.deepEqual([atlas.width,atlas.height],[128,2560]);const thumb=await decodePNG(await read('dist/thumbnail-textures/surfaces.png'),{maxDimension:4096,maxPixels:2097152});assert.deepEqual([...atlas.pixels.slice(128*512*4,128*1280*4)],[...thumb.pixels.slice(128*512*4)]);
 const pix=(x,y)=>[...atlas.pixels.slice((y*128+x)*4,(y*128+x)*4+3)];assert.ok(pix(32,1280+14)[1]>200);assert.ok(pix(32,1280+256+14)[1]<100);assert.ok(pix(14,1280+32)[0]<100);assert.ok(pix(49,1280+32)[0]>200);
});
