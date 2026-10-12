// Run on the SAME device/network against the audit and candidate builds.
// npm install --no-save playwright (or provide EPIK_PLAYWRIGHT_PATH).
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url),{chromium,_electron}=require(process.env.EPIK_PLAYWRIGHT_PATH||'playwright');
const base=process.env.EPIK_PROFILE_URL||(process.env.EPIK_APP_EXE?'https://epikblox-website.justusguy421.workers.dev':'http://127.0.0.1:8787'),output=resolve(process.env.EPIK_PROFILE_OUTPUT||'profiling-results');
await mkdir(output,{recursive:true});
const electron=process.env.EPIK_APP_EXE?await _electron.launch({executablePath:process.env.EPIK_APP_EXE,env:{...process.env,EPIKBLOX_PROFILE:'1'}}):null;
const browser=electron?null:await chromium.launch({headless:false,chromiumSandbox:true});
const context=electron?electron.context():await browser.newContext(process.env.EPIK_PROFILE_STORAGE?{storageState:process.env.EPIK_PROFILE_STORAGE}:{});
const page=electron?await electron.firstWindow():await context.newPage();
const identity=electron?await electron.evaluate(({app})=>({version:app.getVersion(),packaged:app.isPackaged,platform:process.platform,electron:process.versions.electron})): {browser:browser.version(),platform:process.platform};
const cdp=await context.newCDPSession(page);await cdp.send('Performance.enable');await cdp.send('Network.enable');
await context.addInitScript(()=>{
 const report=window.__epikProfile={marks:{},longTasks:[],frames:[],failures:[]},mark=key=>{report.marks[key]??=performance.now();};
 let previous;function frame(now){if(previous&&report.frames.length<5000)report.frames.push(now-previous);previous=now;requestAnimationFrame(frame);}requestAnimationFrame(frame);
 try{new PerformanceObserver(list=>{for(const e of list.getEntries())report.longTasks.push({start:e.startTime,duration:e.duration});}).observe({type:'longtask',buffered:true});}catch{}
 addEventListener('error',e=>{if(e.target?.src)report.failures.push(new URL(e.target.src,location.href).pathname);},true);
 const check=()=>{
  if(document.querySelector('.site-nav'))mark('shellDOM');
  const controls=document.querySelector('#character-content:not([hidden]),#home-content:not([hidden]),#catalog,#members,#friend-content:not([hidden]),#game-list');if(controls)mark('controlsDOM');
  const visible=[...document.querySelectorAll('img[aria-busy],.avatar-canvas')].filter(el=>{const b=el.getBoundingClientRect();return b.width&&b.height&&b.top<innerHeight&&b.bottom>0;});
  if(visible.length&&visible.every(el=>el.tagName==='IMG'?el.complete&&el.naturalWidth&&el.getAttribute('aria-busy')==='false':el.parentElement.dataset.appearanceState==='ready'))mark('visibleAvatarsReady');
 };
 new MutationObserver(check).observe(document,{subtree:true,childList:true,attributes:true});addEventListener('load',check,true);
});
const runs=[];
for(const cache of ['cold','warm'])for(let repeat=0;repeat<3;repeat++)for(const path of ['/home/','/character/','/catalog/','/members/','/friends/','/games/']){
 if(cache==='cold')await cdp.send('Network.clearBrowserCache');
 const network=[],onRequest=e=>network.push({id:e.requestId,path:new URL(e.request.url).pathname,start:e.timestamp}),onResponse=e=>{const row=network.findLast(r=>r.id===e.requestId);if(row)Object.assign(row,{status:e.response.status,timing:e.response.timing,cache:e.response.fromDiskCache});},onFinish=e=>{const row=network.findLast(r=>r.id===e.requestId);if(row)Object.assign(row,{end:e.timestamp,bytes:e.encodedDataLength});};
 cdp.on('Network.requestWillBeSent',onRequest);cdp.on('Network.responseReceived',onResponse);cdp.on('Network.loadingFinished',onFinish);
 await page.goto(new URL(path,base).href,{waitUntil:'domcontentloaded'}).catch(()=>{});
 await page.waitForTimeout(10000);
 const before=await cdp.send('Performance.getMetrics');await page.waitForTimeout(3000);const after=await cdp.send('Performance.getMetrics');
 const data=await page.evaluate(()=>({...window.__epikProfile,paints:performance.getEntriesByType('paint').map(e=>e.toJSON()),navigation:performance.getEntriesByType('navigation').map(e=>e.toJSON()),heap:performance.memory?.usedJSHeapSize,actualPage:location.pathname}));
 runs.push({cache,repeat,path,data,network,idleBefore:before.metrics,idleAfter:after.metrics});
 cdp.off('Network.requestWillBeSent',onRequest);cdp.off('Network.responseReceived',onResponse);cdp.off('Network.loadingFinished',onFinish);
 await writeFile(resolve(output,'runs.json'),JSON.stringify({identity,measuredAt:new Date().toISOString(),runs},null,2));
}
await electron?.close();await browser?.close();
