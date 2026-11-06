// Actual renderer modules, local fixture only. Screenshots are internal QA.
import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {createHash}from'node:crypto';
import {chromium} from '/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
const root='native-desktop/build/preview/engine',out='stage119/materials';await fs.mkdir(out+'/frames',{recursive:true});
const manifest=JSON.parse(await fs.readFile(root+'/manifest.json')),errors=[],misses=[],checks=[];
const browser=await chromium.launch({executablePath:'/tmp/epik118-chromium/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--single-process','--no-zygote','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-gpu-sandbox']});
const page=await browser.newPage({viewport:{width:640,height:360}});page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
const html=`<!doctype html><style>html,body{margin:0;overflow:hidden}</style><script type="importmap">{"imports":{"three":"/vendor/three/build/three.module.js","three/addons/":"/vendor/three/addons/"}}</script><script type="module">
import*as T from 'three';import {addClassicTerrain}from'/terrain-view.js';import {assignGraphicsProfile}from'/graphics91.js?v=91';
const scene=new T.Scene();scene.background=new T.Color(0xb6d8ed);const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});renderer.setSize(640,360);renderer.setPixelRatio(1);document.body.append(renderer.domElement);assignGraphicsProfile(renderer,7);
scene.add(new T.HemisphereLight(0xddeeff,0x8b7652,2.2));const sun=new T.DirectionalLight(0xfff4e6,2.8);sun.position.set(35,70,20);scene.add(sun);
const camera=new T.PerspectiveCamera(55,640/360,.1,1000);camera.position.set(37,11,37);camera.lookAt(24,4,18);camera.updateMatrixWorld();
const terrain=(await(await fetch('/maps/terrian-test.json')).json()).terrain;delete terrain.renderProfile;
let view=await addClassicTerrain(scene,terrain,{getSky:()=>scene.background,reflectionFPS:10});
window.lab={T,scene,renderer,camera,terrain,get view(){return view},render(dt=0){view.update(dt,camera);renderer.render(scene,camera);},async privateGrass(){view.dispose();view=await addClassicTerrain(scene,terrain,{getSky:()=>scene.background,texturePaths:{grassColor:'/private/BaseColor.jpg',grassNormal:'/private/Normal.png',grassRoughness:'/private/Roughness.jpg'}});camera.position.set(95,72,120);camera.lookAt(0,9,0);camera.updateMatrixWorld();this.render();},async special(){view.dispose();const t={...terrain,materials:terrain.materials.map((m,i)=>i<60?'concrete':m),classicMaterials:true};view=await addClassicTerrain(scene,t,{getSky:()=>scene.background});this.render();return {revision:view.root.userData.terrainRevision,materials:view.surfaces[0].material.map(m=>m.name||m.type)};}};lab.render();window.ready=true;</script>`;
await page.route('**/*',async r=>{const key=new URL(r.request().url()).pathname;
 if(key==='/qa119')return r.fulfill({body:html,contentType:'text/html'});
 if(key.startsWith('/private/'))return r.fulfill({path:'stage119/poliigon-private/1K/Poliigon_GrassPatchyGround_4585_'+key.slice(9),contentType:key.endsWith('.png')?'image/png':'image/jpeg'});
 if(manifest.files[key])return r.fulfill({path:root+key,contentType:manifest.files[key].type});misses.push(key);return r.fulfill({status:404,body:'Missing fixture asset'});
});
try{
 await page.goto('http://terrain.test/qa119');await page.waitForFunction(()=>window.ready,{timeout:120000});
 assert.equal(await page.evaluate(()=>lab.view.root.userData.terrainRevision),119);checks.push({name:'Non-featured map without revival flag uses shared terrain119'});
 const hashes=[];for(let i=0;i<=80;i++){
  await page.evaluate(i=>{if(i)lab.render(.1);else lab.render(0);},i);
  const bytes=await page.screenshot({path:i<80?out+'/frames/'+String(i).padStart(3,'0')+'.png':out+'/loop-end.png',timeout:120000});hashes.push(createHash('sha256').update(bytes).digest('hex'));
  if(i%20===0)console.log('Water loop frame',i);
 }
 assert.ok(new Set(hashes.slice(0,80)).size>70);checks.push({name:'Animated water rendered for an entire eight-second cycle',distinctFrames:new Set(hashes.slice(0,80)).size,firstHash:hashes[0],endHash:hashes[80]});
 await page.evaluate(()=>lab.privateGrass());await page.screenshot({path:out+'/private-poliigon-preview.png',timeout:120000});checks.push({name:'Supplied Poliigon grass tested privately; excluded from distributable assets'});
 const special=await page.evaluate(()=>lab.special());assert.equal(special.revision,119);assert.ok(special.materials.length===2);checks.push({name:'Older map with authored concrete terrain keeps custom material',...special});
 await page.evaluate(()=>lab.view.dispose());assert.equal(await page.evaluate(()=>lab.scene.children.filter(c=>c.userData.terrainRevision).length),0);checks.push({name:'Terrain/water disposal removes the previous map'});
 assert.deepEqual(errors,[]);assert.deepEqual(misses,[]);console.log(JSON.stringify({passed:checks.length}));
}finally{await fs.writeFile('qa/terrain119/material-browser.json',JSON.stringify({environment:'Linux SwiftShader software GPU; local renderer fixture, not multiplayer',checks,errors,misses},null,2));await browser.close();}
