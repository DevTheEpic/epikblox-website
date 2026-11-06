import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';
const {chromium:pw}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browserArgs=JSON.parse(process.env.CHROMIUM_ARGS||'["--no-sandbox","--enable-unsafe-swiftshader"]');
import {terrainLabHTML106,terrainMap106} from '../../src/terrain-lab106.js';
import {patchGameplayLab97} from '../../src/game-feel97.js';
const root=new URL('../../',import.meta.url).pathname,outDir=process.env.EPIK_QA_OUT||'/tmp/epik-terrain107';await fs.mkdir(outDir,{recursive:true});
const source=patchGameplayLab97(await fs.readFile(root+'/qa/terrain106/game106-live.js','utf8'),{mode:'baseline'}).replace('lab97:{stop:','lab97:{terrain:Ve,stop:');
const proxy=spawn('python3',[root+'/qa/terrain106/proxy.py'],{stdio:'ignore',env:{...process.env,EPIK_QA_CACHE:process.env.EPIK_QA_CACHE||'/tmp/epik-terrain107-cache'}});
const browser=await pw.launch({executablePath:process.env.CHROMIUM_PATH,args:browserArgs,headless:true});
const requests=[],failed=[];
const page=await browser.newPage({viewport:{width:1024,height:600}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&/shader error|WebGLProgram|VALIDATE_STATUS/i.test(m.text()))errors.push(m.text());});
page.on('request',r=>requests.push(r.url()));page.on('requestfailed',r=>failed.push({url:r.url(),failure:r.failure()}));
const user={loggedIn:true,playerId:0,username:'Local terrain fixture',data:{}};
try{
 await page.route('**/terrain106.js?v=106',r=>r.fulfill({path:root+'/dist/terrain106.js',contentType:'application/javascript'}));
 await page.route('**/api/gameplay-lab97/terrain106',r=>r.fulfill({body:terrainLabHTML106,contentType:'text/html'}));
 await page.route('**/api/gameplay-lab97/terrain106/session',r=>r.fulfill({json:{user,map:terrainMap106}}));
 await page.route('**/api/gameplay-lab97/client.js?mode=baseline',r=>r.fulfill({body:source,contentType:'application/javascript'}));
 await page.route('**/lab-client.js',r=>r.fulfill({body:source,contentType:'application/javascript'}));
 const results=[];
 for(const candidate of [false,true]){
  if(candidate){await page.goto('http://127.0.0.1:8091/api/gameplay-lab97/terrain106');await page.waitForFunction(()=>window.epikTerrain106,{timeout:120000});assert.equal(await page.locator('#station97 option').count(),3);await page.locator('#station97').selectOption('2');await page.locator('#reset97').click();await page.locator('#station97').selectOption('0');await page.evaluate(()=>{window.g=epikTerrain106.game;window.map106=epikTerrain106.map;g.lab97.stop();});}
  else{await page.goto('http://127.0.0.1:8091/qa101');await page.addScriptTag({type:'importmap',content:JSON.stringify({imports:{three:'/vendor/three/build/three.module.js','three/addons/':'/vendor/three/addons/'}})});await page.evaluate(async({map,user})=>{const {startGame}=await import('/lab-client.js');window.map106=map;window.g=await startGame({user,map,gameId:'terrian-test',game:{id:'terrain-fixture',name:'Terrain test',tools:[]}});g.lab97.stop();},{user,map:JSON.parse(await fs.readFile(root+'/dist/maps/terrian-test.json','utf8'))});}
  const report=await page.evaluate(async()=>{
   const root=g.scene.getObjectByName('Revival smooth terrain'),surface=root.children.find(x=>x.userData.terrainSurface),water=root.getObjectByName('Water'),t=map106.terrain,n=t.columns+1;
   g.graphics.setMode(7);g.camera.position.set(-72,53,93);g.controls.target.set(15,8,10);g.controls.update();g.lab97.advance(17);g.renderer.compile(g.scene,g.camera);g.renderer.render(g.scene,g.camera);
   const report={revision:root.userData.terrainRevision,triangles:surface.geometry.attributes.position.count/3,style:surface.material.userData.style106,detail:surface.material.userData.terrain105.terrainDetail105.value,waterSize:[water.material.uniforms.epikWaterAtlas.value.image.width,water.material.uniforms.epikWaterAtlas.value.image.height],probes:[]};
   for(const [x,z]of[[-48,56],[0,0],[44,-28],[-80,-80],[90,50]]){const hit=g.physics.ray({x,y:100,z},{x:0,y:-1,z:0},200,null,c=>!!c.userData?.terrain);report.probes.push({x,z,height:hit?100-hit.timeOfImpact:null});}
   g.graphics.setMode(2);g.renderer.render(g.scene,g.camera);report.lowDetail=surface.material.userData.terrain105.terrainDetail105.value;g.graphics.setMode(7);
   const center=Math.floor(t.rows/2)*n+Math.floor(t.columns/2),k=t.heights.reduce((best,h,i)=>{const x=t.origin[0]+i%n*t.cell,z=t.origin[1]+Math.floor(i/n)*t.cell;return Math.abs(x)<70&&Math.abs(z)<70&&h<t.heights[best]?i:best;},center),x=t.origin[0]+k%n*t.cell,z=t.origin[1]+Math.floor(k/n)*t.cell;
   const camera=g.camera.clone();camera.position.set(x,t.waterLevel-3,z);camera.lookAt(x+12,t.waterLevel-4,z-15);camera.updateMatrixWorld();g.lab97.terrain.update(.5,camera);g.renderer.render(g.scene,camera);report.underwater={active:g.scene.userData.underwater106,sky:g.skyScene.visible,fogNear:g.scene.fog.near,color:g.scene.background.getHex()};
   camera.position.y=t.waterLevel+3;g.lab97.terrain.update(.016,camera);report.exit={active:g.scene.userData.underwater106,sky:g.skyScene.visible};
   const T=await import('three'),target=new T.WebGLRenderTarget(160,90),frames=[],renderer=g.renderer,previous=renderer.getRenderTarget(),auto=renderer.autoClear;target.texture.colorSpace=T.SRGBColorSpace;camera.position.set(x,t.waterLevel+2.8,z+15);camera.lookAt(x+8,t.waterLevel,z-15);camera.updateMatrixWorld();
   for(let i=0;i<2;i++){g.lab97.terrain.update(i?1:0,camera);renderer.setRenderTarget(target);renderer.autoClear=true;renderer.render(g.skyScene,camera);renderer.autoClear=false;renderer.clearDepth();renderer.render(g.scene,camera);const p=new Uint8Array(160*90*4);renderer.readRenderTargetPixels(target,0,0,160,90,p);frames.push(p);}
   report.wavePixels=0;for(let i=0;i<frames[0].length;i+=4)if(Math.abs(frames[0][i]-frames[1][i])+Math.abs(frames[0][i+1]-frames[1][i+1])+Math.abs(frames[0][i+2]-frames[1][i+2])>12)report.wavePixels++;
   renderer.setRenderTarget(previous);renderer.autoClear=auto;target.dispose();return report;
  });
  assert.equal(report.triangles,candidate?52480:7680);assert.equal(report.style.grassTexture,1);assert.equal(report.underwater.active,true);assert.equal(report.underwater.sky,false);assert.equal(report.exit.active,false);assert.equal(report.exit.sky,true);assert.equal(report.detail,1);assert.equal(report.lowDetail,0);assert.ok(report.wavePixels>50);assert.equal(errors.length,0);results.push({candidate,...report});
  if(candidate){await page.setViewportSize({width:740,height:390});await page.evaluate(()=>g.renderer.render(g.scene,g.camera));assert.equal(errors.length,0);}
  await page.evaluate(()=>g.dispose());
 }
 await fs.writeFile(outDir+'/browser-live.json',JSON.stringify({results,errors,mobileViewport:[740,390],checkpointStations:3},null,2));console.log('Featured terrain and private checkpoint passed');
}finally{await fs.writeFile(outDir+'/requests.json',JSON.stringify({requests,failed,errors},null,2));await browser.close();proxy.kill();}
