import {spawn} from 'node:child_process';
const {chromium:pw}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browserArgs=JSON.parse(process.env.CHROMIUM_ARGS||'["--no-sandbox","--enable-unsafe-swiftshader"]');

import fs from 'node:fs/promises';
import {handleGameplayLab97} from '../../src/gameplay-lab97.js';
const root=new URL('../../',import.meta.url).pathname;
const {patchHumanoid104}=await import('../../src/humanoid104.js');
const source=patchHumanoid104(await fs.readFile(root+'/qa/humanoid104/game103-before.js','utf8'));
const proxy=spawn('python3',[root+'/qa/humanoid104/proxy.py'],{stdio:'ignore'}),browser=await pw.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:browserArgs});
const report={kind:'actual client local fixture; not authenticated live-owner or multiplayer proof',desktop:{},mobile:{},errors:[]};
try{
 for(const mobile of [process.argv[2]==='mobile']){
  const context=await browser.newContext(mobile?{viewport:{width:740,height:390},hasTouch:true,isMobile:true}:{viewport:{width:1280,height:720}});
  const page=await context.newPage();page.on('pageerror',e=>{report.errors.push(e.message);console.log('PAGEERROR',e.message)});page.on('response',r=>{if(r.status()>=400)console.log('HTTP',r.status(),r.url())});page.on('console',m=>{if(m.type()==='error')console.log('CONSOLE',m.text())});
  await page.route('**/humanoid104.js*',r=>r.fulfill({path:root+'/epikblox-blank/public/humanoid104.js',contentType:'application/javascript'}));
  await page.route('**/api/gameplay-lab97**',async route=>{
   const r=await handleGameplayLab97(new Request(route.request().url()),{},async()=>({playerId:4,username:'Bustus',data:{}}),{getBundle:async()=>new Response(source)});
   await route.fulfill({status:r.status,headers:Object.fromEntries(r.headers),body:await r.text()});
  });
  await page.route(/\/gameplay-(?:lab97|feel97)\.(js|css)/,async route=>{const path=new URL(route.request().url()).pathname;await route.fulfill({path:root+'/epikblox-blank/public'+path,contentType:path.endsWith('.css')?'text/css':'application/javascript'});});
  await page.goto('http://127.0.0.1:8091/api/gameplay-lab97?mode=checkpoint');
  try{await page.waitForFunction(()=>window.epikLab97,null,{timeout:90000});}catch(e){console.log('FAILED',await page.locator('body').innerText());throw e;}
  await page.evaluate(()=>{epikLab97.game.graphics.setMode(2);});
  const r=mobile?report.mobile:report.desktop;
  r.initial=await page.evaluate(()=>({status:document.querySelector('#status97').textContent,stations:document.querySelector('#station97').options.length,parts:epikLab97.game.physics.parts.bodies.size,rig:epikLab97.game.local.rigType}));
  const cdp=await context.newCDPSession(page);
  if(!mobile){
   await page.locator('#lab97>details').evaluate(e=>e.open=false);
   await page.mouse.click(550,450);const start=await page.evaluate(()=>({...epikLab97.game.mine.body.translation()}));
   await page.keyboard.down('w');await page.waitForTimeout(400);await page.keyboard.up('w');
   const moved=await page.evaluate(()=>({...epikLab97.game.mine.body.translation()}));r.walkDistance=Math.hypot(moved.x-start.x,moved.z-start.z);
   await page.locator('#lab97>details').evaluate(e=>e.open=true);await page.locator('#notes97').fill('wasd space typing');
   const before=await page.evaluate(()=>({...epikLab97.game.mine.body.translation()}));await page.keyboard.press('Space');await page.waitForTimeout(300);const after=await page.evaluate(()=>({...epikLab97.game.mine.body.translation()}));r.typingDrift=Math.hypot(after.x-before.x,after.y-before.y,after.z-before.z);
   await page.selectOption('#station97','2');r.stationPosition=await page.evaluate(()=>({...epikLab97.game.mine.body.translation()}));
   await page.selectOption('#station97','0');await page.locator('#lab97>details').evaluate(e=>e.open=false);await page.mouse.click(550,450);
   await page.evaluate(()=>{const p=epikLab97.game.physics,step=p.step.bind(p);window.jumpCount104=0;p.step=()=>{step();jumpCount104+=p.events.filter(e=>e.id==='local'&&e.name==='jump').length;};});await page.keyboard.down('Space');await page.waitForTimeout(1800);await page.keyboard.up('Space');r.heldJump=await page.evaluate(()=>({state:epikLab97.game.mine.state,y:epikLab97.game.mine.body.translation().y,jumps:window.jumpCount104}));
   await page.keyboard.down('w');await page.waitForTimeout(100);await page.evaluate(()=>dispatchEvent(new Event('blur')));const b=await page.evaluate(()=>({...epikLab97.game.mine.body.translation()}));await page.waitForTimeout(200);const a=await page.evaluate(()=>({...epikLab97.game.mine.body.translation()}));await page.keyboard.up('w');r.blurDrift=Math.hypot(a.x-b.x,a.z-b.z);
   await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
   r.performance=await page.evaluate(()=>new Promise(resolve=>{let t=performance.now(),start=t,values=[];function tick(n){values.push(n-t);t=n;if(n-start<2500)requestAnimationFrame(tick);else{values.shift();values.sort((a,b)=>a-b);resolve({approximation:'4x CPU throttle, headless software WebGL, graphics tier 2; not a physical mobile device',samples:values.length,medianMs:values[Math.floor(values.length*.5)],p95Ms:values[Math.floor(values.length*.95)],over50ms:values.filter(v=>v>50).length});}}requestAnimationFrame(tick);}));
   await cdp.send('Emulation.setCPUThrottlingRate',{rate:1});
  }else{
   const rect=await page.locator('#mobile-stick').boundingBox(),jump=await page.locator('#mobile-jump').boundingBox();r.controlRects={rect,jump};
   const p={id:1,x:rect.x+rect.width/2,y:rect.y+rect.height/2};
   const camera={id:2,x:410,y:180};
   const send=async(type,points)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points});
   const start=await page.evaluate(()=>({p:{...epikLab97.game.mine.body.translation()},yaw:epikLab97.game.controls.getAzimuthalAngle()}));
   await send('touchStart',[p]);await send('touchMove',[{...p,y:p.y-27}]);await send('touchStart',[{...p,y:p.y-27},camera]);
   await send('touchMove',[{...p,y:p.y-27},{...camera,x:camera.x+60}]);await page.waitForTimeout(250);
   const moved=await page.evaluate(()=>({p:{...epikLab97.game.mine.body.translation()},yaw:epikLab97.game.controls.getAzimuthalAngle()}));
   r.moveWhileTurn={distance:Math.hypot(moved.p.x-start.p.x,moved.p.z-start.p.z),yawChange:Math.atan2(Math.sin(moved.yaw-start.yaw),Math.cos(moved.yaw-start.yaw))};
   const j={id:3,x:jump.x+jump.width/2,y:jump.y+jump.height/2};await send('touchStart',[{...p,y:p.y-27},{...camera,x:camera.x+60},j]);await page.waitForTimeout(180);
   r.jumpWhileMove=await page.evaluate(()=>({state:epikLab97.game.mine.state,y:epikLab97.game.mine.body.translation().y,speed:epikLab97.game.mine.speed,yaw:epikLab97.game.controls.getAzimuthalAngle()}));
   await send('touchEnd',[]);await page.waitForTimeout(750);r.released=await page.evaluate(()=>({state:epikLab97.game.mine.state,speed:epikLab97.game.mine.speed}));
  }
  await page.screenshot({path:mobile?'ui104-mobile.png':'ui104-desktop.png'});await context.close();
 }
 await fs.writeFile('ui104-'+(process.argv[2]||'desktop')+'.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{await browser.close();proxy.kill();}
