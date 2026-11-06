import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {chromium} from '/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';

// Anonymous live-site requests use Node's environment proxy. No fixture data.
const site='https://epikblox-website.justusguy421.workers.dev',cache=new Map();
const browser=await chromium.launch({executablePath:'/tmp/epik118-chromium/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--single-process','--no-zygote']});
try {
 const context=await browser.newContext({viewport:{width:1280,height:900}});
 let searches=0;const errors=[];
 await context.route('**/*',async route=>{
  const url=route.request().url(),u=new URL(url);
  if(u.origin!==site)return route.abort();
  if(u.pathname==='/api/search')searches++;
  try {
   let promise=cache.get(url);
   if(!promise){promise=(async()=>{const r=await fetch(url,{signal:AbortSignal.timeout(45000)});return {status:r.status,contentType:r.headers.get('content-type')||'application/octet-stream',body:Buffer.from(await r.arrayBuffer())};})();cache.set(url,promise);}
   await route.fulfill(await promise);
  }catch(e){errors.push({path:u.pathname,error:String(e)});await route.abort();}
 });
 const page=await context.newPage();
 await page.goto(site+'/new/bobux/',{waitUntil:'domcontentloaded',timeout:60000});
 const input=page.locator('#navbar-universal-search input');
 await page.locator('.site-bobux124-toggle').waitFor();
 await input.fill('te');await page.waitForTimeout(400);
 assert.equal(searches,0);
 assert.equal(await page.locator('.epik-search-results').count(),0);
 await input.press('Enter');await page.waitForURL('**/new/search/?q=te');
 await page.locator('#search-results125').waitFor({state:'visible',timeout:60000});
 const players=await page.locator('#search-players-list125 h3').allTextContents();
 const games=await page.locator('#search-games-list125 h3').allTextContents();
 assert(players.length>0);assert(games.length>0);
 assert.equal(await page.locator('.site-bobux124-toggle img').evaluate(e=>getComputedStyle(e).filter),'brightness(0) invert(1)');
 assert.equal(await page.locator('.epik-search-results').count(),0);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await page.locator('#search-games-list125').scrollIntoViewIfNeeded();
 await page.waitForFunction(()=>[...document.querySelectorAll('#search-results125 img')].every(image=>image.complete&&image.naturalWidth>0),null,{timeout:60000});
 await page.evaluate(()=>scrollTo(0,0));
 await page.screenshot({path:'stage125/search-live.png',fullPage:true});
 const report={passed:true,liveData:true,authenticated:false,headerSubmit:true,noSearchWhileTyping:true,noDropdown:true,whiteIcon:true,headshotsAndThumbnailsLoaded:true,players:players.length,games:games.length,transportErrors:errors};
 await fs.writeFile('qa/search125/live-browser-results.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}finally{await browser.close();}
