import {chromium} from '/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
import fs from 'node:fs/promises';import assert from 'node:assert/strict';
const browser=await chromium.launch({executablePath:'/workspace/scratch/7f0fc0ed844b/qa-chromium126/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--single-process','--no-zygote']});
try{
 const page=await browser.newPage({viewport:{width:1280,height:800}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.setContent('<!doctype html><html><head><style>body{margin:0;background:#abd3eb}canvas{width:100vw;height:100vh}#hud{position:fixed;inset:16px auto auto 16px;background:#222;color:white;padding:16px}#hiddenPanel{display:none}</style></head><body><div><canvas></canvas></div><div id="hud">EpikBlox control test<input id="chat"></div><div id="hiddenPanel">Normally hidden</div></body></html>');
 await page.addScriptTag({content:await fs.readFile('client/display-shortcuts129.js','utf8')});
 await page.evaluate(()=>{const canvas=document.querySelector('canvas');window.epikDisplayShortcuts129.bindGame({canvas,joined:true,hud:{menu:{close(){}}}});window.movement=0;window.graphics=0;addEventListener('keydown',e=>{if(e.key==='w')movement++;if(e.key==='F10')graphics++;});});
 await page.locator('#chat').focus();await page.keyboard.press('F10');
 assert.equal(await page.locator('#hud').evaluate(e=>getComputedStyle(e).visibility),'hidden');assert.equal(await page.locator('canvas').evaluate(e=>getComputedStyle(e).visibility),'visible');assert.equal(await page.locator('#hiddenPanel').evaluate(e=>getComputedStyle(e).display),'none');
 assert.equal(await page.locator('[role=status]').textContent(),'Press F10 to regain GUI');
 await page.keyboard.press('w');assert.equal(await page.evaluate(()=>movement),1);assert.equal(await page.evaluate(()=>graphics),0);
 await page.screenshot({path:'qa/client129/gui-hidden.png'});
 await page.keyboard.press('F10');assert.equal(await page.locator('#hud').evaluate(e=>getComputedStyle(e).visibility),'visible');assert.equal(await page.locator('#hiddenPanel').evaluate(e=>getComputedStyle(e).display),'none');
 await page.keyboard.press('F11');await page.waitForFunction(()=>!!document.fullscreenElement);assert.equal(await page.locator('[role=status]').textContent(),'Press F11 to exit Fullscreen');await page.screenshot({path:'qa/client129/fullscreen-notice.png'});
 await page.keyboard.press('F11');await page.waitForFunction(()=>!document.fullscreenElement);assert.equal(await page.locator('[role=status]').isVisible(),false);
 assert.deepEqual(errors,[]);
 const report={environment:'Linux Chromium UI fixture, not Windows native app or real multiplayer',f10HidesHud:true,canvasVisibleAndMovementActive:true,formerGraphicsShortcutSuppressed:true,restoresPriorVisibility:true,f11ActualBrowserFullscreen:true,noticesVerified:true,pageErrors:errors};await fs.writeFile('qa/client129/shortcuts-browser-results.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{await browser.close();}
