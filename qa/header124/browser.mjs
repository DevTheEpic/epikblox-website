import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from '/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
import {header124HTML} from '../../src/header124.js';
const root=process.cwd(),site='https://epikblox-website.justusguy421.workers.dev';
const browser=await chromium.launch({executablePath:'/tmp/epik118-chromium/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--single-process','--no-zygote']});
const results=[];
let user={loggedIn:false},failure=false,inject=true;
try{
 const context=await browser.newContext();
 await context.route('**/*',async route=>{
  const u=new URL(route.request().url());let name=u.pathname;
  if(u.origin!==site)return route.abort();
  if(name.startsWith('/api/')){
   const me=name==='/api/me';
   return route.fulfill({status:me&&failure?503:200,contentType:'application/json',body:JSON.stringify(me?user:name==='/api/search'?{players:[{username:'Search fixture',url:'/new/users/123',headshot:'/Epic.ico'}],games:[{name:'Game fixture',url:'/new/games/'}]}:{items:[],friends:[],games:[]})});
  }
  if(!path.extname(name))name=name.replace(/\/$/,'')+'/index.html';
  const special={'/search115.js':'web115/search.js','/search115.css':'web115/search.css'};
  const options=special[name]?[special[name]]:['stage124/assets'+name,'stage124/pages'+name,'stage123/assets'+name,'client/runtime-snapshot'+name];
  for(const file of options){try{
   let body=await fs.readFile(path.join(root,file));
   if(name.endsWith('.html')&&inject)body=Buffer.from(header124HTML(body.toString()));
   const types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.woff':'font/woff','.ttf':'font/ttf','.ico':'image/x-icon'};
   return route.fulfill({body,contentType:types[path.extname(name)]||'application/octet-stream'});
  }catch{}}
  return route.fulfill({status:404,body:'Not found'});
 });
 const baseline=await context.newPage();await baseline.setViewportSize({width:1280,height:900});inject=false;
 await baseline.goto(site+'/new/bobux/',{waitUntil:'networkidle'});
 const oldWidth=await baseline.locator('#navbar-universal-search').evaluate(e=>e.getBoundingClientRect().width);
 await baseline.close();inject=true;
 for(const width of [1440,1280,1024,768,390,320])for(const theme of ['white','black'])for(const member of [true,false]){
  user=member?{loggedIn:true,username:'Header QA fixture',playerId:123,data:{bobux:1500},community:{accepted:true}}:{loggedIn:false};
  const page=await context.newPage();await page.setViewportSize({width,height:900});
  await page.addInitScript(t=>localStorage.setItem('epik.new.theme',t),theme);
  await page.goto(site+'/new/bobux/',{waitUntil:'networkidle'});
  const button=page.locator('.site-bobux124-toggle');await button.waitFor();
  await page.waitForFunction(expected=>document.querySelector('.site-bobux124-amount')?.textContent===expected,member?'1.5k':'—');
  const geometry=await page.evaluate(()=>{
   const b=s=>{const r=document.querySelector(s).getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width}};
   return {overflow:document.documentElement.scrollWidth>innerWidth,search:b('#navbar-universal-search'),button:b('.site-bobux124-toggle'),theme:b('#site-theme-toggle')};
  });
  assert.equal(geometry.overflow,false,JSON.stringify({width,theme,member,geometry}));
  assert(geometry.button.right<=geometry.theme.left+1);
  assert(geometry.button.left>=0&&geometry.theme.right<=width);
  if(width>=1024)assert(geometry.search.right<=geometry.button.left);
  if(width===1280)assert(geometry.search.width>oldWidth+150);
  await button.click();await page.locator('.site-bobux124-panel').waitFor({state:'visible'});
  assert.equal(await button.getAttribute('aria-expanded'),'true');
  assert.equal(await page.locator('.site-bobux124-exact').innerText(),member?'1,500 Bobux':'Sign in to see your balance.');
  assert.equal(await page.locator('.site-bobux124-panel a').allTextContents().then(a=>a.join(',')),'Bobux,Terms');
  assert.equal(await page.locator('.site-bobux124-panel a').nth(1).getAttribute('href'),'/new/terms/#purchases-and-chargebacks');
  const panel=await page.locator('.site-bobux124-panel').boundingBox();assert(panel.x>=0&&panel.x+panel.width<=width);
  if(member&&[1280,390].includes(width))await page.screenshot({path:`stage124/header-${width}-${theme}.png`,fullPage:false});
  await page.keyboard.press('Escape');assert.equal(await button.getAttribute('aria-expanded'),'false');assert.equal(await button.evaluate(b=>b===document.activeElement),true);
  await page.keyboard.press('ArrowDown');assert.equal(await page.locator('.site-bobux124-panel a').first().evaluate(a=>a===document.activeElement),true);
  await page.keyboard.press('Tab');assert.equal(await page.locator('.site-bobux124-panel a').nth(1).evaluate(a=>a===document.activeElement),true);
  await page.keyboard.press('Escape');
  await button.click();await page.locator('#bobux-support-title').click();assert.equal(await button.getAttribute('aria-expanded'),'false');
  await page.locator('#site-theme-toggle').click();assert.equal(await page.locator('html').getAttribute('data-epik-theme'),theme==='white'?'black':'white');
  await page.evaluate(()=>document.dispatchEvent(new Event('epik:navigation-ready')));assert.equal(await page.locator('.site-bobux124-toggle').count(),1);
  if(width===1280&&theme==='white'&&member){
   const search=page.locator('#navbar-universal-search input');await search.fill('fixture');await page.locator('.epik-search-result').first().waitFor();
   assert.equal(await page.locator('.epik-search-results h3').allTextContents().then(a=>a.join(',')),'Players,Games');
   await button.click();await page.locator('.site-bobux124-panel a').nth(1).click();await page.waitForURL('**/new/terms/#purchases-and-chargebacks');
   const heading=await page.locator('#purchases-heading').boundingBox();assert(heading.y>=100&&heading.y<900);
   await page.locator('.site-bobux124-toggle').click();await page.locator('.site-bobux124-panel a').first().click();await page.waitForURL('**/new/bobux/');
  }
  results.push({width,theme,member,...geometry});await page.close();console.log('Layout passed',width,theme,member?'member':'guest');
 }
 for(const [value,expected] of [[0,'0'],[1000,'1k'],[999999,'999.9k'],[1000000,'1m'],[Number.MAX_SAFE_INTEGER,'9007.1t']]){
  user={loggedIn:true,username:'Header QA fixture',playerId:123,data:{bobux:value},community:{accepted:true}};
  const page=await context.newPage();await page.setViewportSize({width:320,height:900});await page.goto(site+'/new/bobux/',{waitUntil:'networkidle'});
  assert.equal(await page.locator('.site-bobux124-amount').innerText(),expected);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.close();
 }
 failure=true;const failed=await context.newPage();await failed.goto(site+'/new/bobux/',{waitUntil:'networkidle'});
 await failed.locator('.site-bobux124-toggle').click();assert.match(await failed.locator('.site-bobux124-exact').innerText(),/unavailable/i);assert.equal(await failed.locator('.site-bobux124-amount').innerText(),'—');await failed.close();failure=false;
 for(const route of ['/new/games/','/new/catalog/','/new/terms/']){
  const page=await context.newPage();await page.goto(site+route,{waitUntil:'networkidle'});assert.equal(await page.locator('.site-bobux124-toggle').count(),1);await page.close();
 }
 const report={passed:true,accountData:'Explicit browser fixtures; no account balances modified',oldSearchWidth:oldWidth,layouts:results,largeBalances:5,failedRequest:true,links:true,searchResults:true,keyboard:true,duplicateMount:true,otherPages:3};
 await fs.writeFile('qa/header124/browser-results.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:true,layouts:results.length,otherPages:3,oldWidth,newWidth:results.find(x=>x.width===1280&&!x.member).search.width}));
}finally{await browser.close();}
