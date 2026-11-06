import {spawn} from 'node:child_process';
const {chromium:pw}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browserArgs=JSON.parse(process.env.CHROMIUM_ARGS||'["--no-sandbox","--enable-unsafe-swiftshader"]');

import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {patchGameplayLab97} from '../../src/game-feel97.js';
const r15=process.argv.includes('--r15'),live=process.argv.includes('--live');
const root=new URL('../../',import.meta.url).pathname,mode=process.argv[2]||'baseline',outDir=process.env.EPIK_QA_OUT||'/tmp/epik-terrain105-qa';
await fs.mkdir(outDir,{recursive:true});
const {patchTerrain105}=await import('../../src/terrain105.js');
const raw=await fs.readFile(live?root+'/qa/terrain105/game105-live.js':root+'/qa/humanoid104/game104-live.js','utf8');
let source=patchGameplayLab97(live?raw:patchTerrain105(raw),{mode});
source=source.replace('lab97:{stop:', 'lab97:{applyStatus:$f,spawnRemote:Xu,getRemote:id=>$e.get(id),removeRemote:sl,stop:');
const proxy=spawn('python3',[root+'/qa/terrain105/proxy.py'],{stdio:'ignore'}),browser=await pw.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:browserArgs});
const page=await browser.newPage({viewport:process.argv.includes('--mobile')?{width:740,height:390}:{width:1024,height:600},hasTouch:process.argv.includes('--mobile'),isMobile:process.argv.includes('--mobile')}),errors=[],requests=[];
page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')console.log('CONSOLE',m.text());});page.on('request',r=>requests.push(r.url()));
try{
 if(!live)await page.route('**/humanoid104.js*',r=>r.fulfill({path:root+'/epikblox-blank/public/humanoid104.js',contentType:'application/javascript'}));
 if(r15)await page.route('**/api/avatar-profile?user=Bustus',r=>r.fulfill({json:{profile:{playerId:4,username:'Bustus',bodyType:'R15'}}}));
 if(!live)await page.route(/\/(terrain105(?:-shape)?\.js|assets\/terrain105\/[^?]+)(?:\?.*)?$/,r=>r.fulfill({path:root+'/dist'+new URL(r.request().url()).pathname,contentType:r.request().url().includes('.png')?'image/png':'application/javascript'}));
 await page.route('**/lab-client.js',r=>r.fulfill({body:source,contentType:'application/javascript'}));
 await page.route('**/gameplay-feel97.js*',r=>r.fulfill({path:root+'/epikblox-blank/public/gameplay-feel97.js',contentType:'application/javascript'}));
 await page.goto('http://127.0.0.1:8091/qa101');
 await page.addScriptTag({type:'importmap',content:JSON.stringify({imports:{three:'/vendor/three/build/three.module.js','three/addons/':'/vendor/three/addons/'}})});
 await page.evaluate(async ({map,r15})=>{const m=await import('/lab-client.js');window.map97=map;window.g=await m.startGame({user:{loggedIn:true,username:r15?'Bustus':'Local physics fixture',playerId:0,data:{}},gameId:'terrian-test',game:{id:'control-lab',name:'Local control test',tools:[]},map});g.graphics.setMode(2);g.lab97.stop();},{map:JSON.parse(await fs.readFile(root+'/dist/maps/terrian-test.json','utf8')),r15});
 const report=await page.evaluate(async()=>{
 const mesh=g.scene.getObjectByName('Revival smooth terrain'),m=mesh?.children.find(m=>m.userData.terrainSurface),R=g.physics.R;
 if(!m)throw Error('New terrain not installed');
 g.camera.position.set(-53,33,73);g.controls.target.set(12,8,0);g.controls.update();g.graphics.setMode(7);
 g.lab97.advance(17);g.renderer.compile(g.scene,g.camera);g.renderer.render(g.scene,g.camera);
 const out={revision:mesh.userData.terrainRevision,triangles:m.geometry.attributes.position.count/3,detail:m.material.userData.terrain105.terrainDetail105.value,geometry:m.geometry.attributes.position.count,waterName:mesh.children.find(o=>o.name==='Water').material.name,waterAtlasSize:[mesh.children.find(o=>o.name==='Water').material.uniforms.epikWaterAtlas.value.image.width,mesh.children.find(o=>o.name==='Water').material.uniforms.epikWaterAtlas.value.image.height],textureSizes:Object.fromEntries(['terrainDiffuse105','terrainNormal105','terrainSpecular105'].map(k=>[k,[m.material.userData.terrain105[k].value.image.width,m.material.userData.terrain105[k].value.image.height]])),probes:[]};
 for(const [x,z]of [[-48,56],[0,0],[44,-28],[-80,-80],[90,50]]){const hit=g.physics.ray({x,y:100,z},{x:0,y:-1,z:0},200,null,c=>!!c.userData?.terrain);out.probes.push({x,z,height:hit?100-hit.timeOfImpact:null});}
 g.graphics.setMode(2);g.lab97.advance(17);g.renderer.render(g.scene,g.camera);out.lowDetail=m.material.userData.terrain105.terrainDetail105.value;
 g.graphics.setMode(7);g.lab97.advance(17);
 const T=await import('three'),target=new T.WebGLRenderTarget(480,270),camera=new T.PerspectiveCamera(60,480/270,.1,1500);target.texture.colorSpace=T.SRGBColorSpace;camera.position.set(-53,33,73);camera.lookAt(12,8,0);camera.updateMatrixWorld();
 g.local.root.visible=false;g.scene.traverse(o=>{if(o.isSprite)o.visible=false;});
 const renderer=g.renderer,previous=renderer.getRenderTarget(),clear=renderer.autoClear;renderer.setRenderTarget(target);renderer.autoClear=true;renderer.render(g.skyScene,camera);renderer.autoClear=false;renderer.clearDepth();renderer.render(g.scene,camera);
 const pixels=new Uint8Array(480*270*4);renderer.readRenderTargetPixels(target,0,0,480,270,pixels);renderer.setRenderTarget(previous);renderer.autoClear=clear;target.dispose();
 let text='';for(let i=0;i<pixels.length;i+=8192)text+=String.fromCharCode(...pixels.subarray(i,i+8192));out.thumbnailPixels=btoa(text);return out;
 });
 await fs.writeFile(outDir+'/thumbnail.rgba',Buffer.from(report.thumbnailPixels,'base64'));delete report.thumbnailPixels;assert.equal(report.detail,1);assert.equal(report.lowDetail,0);assert.equal(report.triangles,7680);assert.deepEqual(report.waterAtlasSize,[1290,1290]);assert.equal(errors.length,0);report.errors=errors;console.log(JSON.stringify(report));await fs.writeFile(outDir+'/browser'+(process.argv.includes('--mobile')?'-mobile':'')+(live?'-live':'')+'.json',JSON.stringify(report,null,2));await page.screenshot({path:outDir+'/game'+(process.argv.includes('--mobile')?'-mobile':'')+'.png'});await page.evaluate(()=>g.dispose());
}finally{await browser.close();proxy.kill();}
