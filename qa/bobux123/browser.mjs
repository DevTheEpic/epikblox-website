import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from '/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
const root=process.cwd(), site='https://epikblox-website.justusguy421.workers.dev';
const browser=await chromium.launch({executablePath:'/tmp/epik118-chromium/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--single-process','--no-zygote']});
const expected=[['80 Bobux','$0.99'],['400 Bobux','$4.99'],['800 Bobux','$9.99'],['1,000 Bobux','$19.99'],['2,000 Bobux','$39.99'],['5,000 Bobux','$59.99']].map(([amount,price])=>[amount,price+' USD']),results=[];
try{
 const context=await browser.newContext();
 await context.route('**/*',async route=>{
  const u=new URL(route.request().url());let name=u.pathname;
  if(u.origin!==site)return route.abort();
  if(name.startsWith('/api/'))return route.fulfill({contentType:'application/json',body:JSON.stringify(name==='/api/me'?{loggedIn:false}:{items:[],friends:[]})});
  if(!path.extname(name))name=name.replace(/\/$/,'')+'/index.html';
  for(const base of ['stage123/assets','web115','client/runtime-snapshot']){
   try{let body=await fs.readFile(path.join(root,base,name));
    if(name.endsWith('.html'))body=Buffer.from(body.toString().replace(/<div class="site-auth">[\s\S]*?<\/form><\/div><\/div>/g,'<div class="site-auth"><span data-guest><a href="/new/signup">Sign Up</a></span><div data-member hidden></div></div>'));
    const types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.woff':'font/woff','.ttf':'font/ttf'};
    return route.fulfill({body,contentType:types[path.extname(name)]||'application/octet-stream'});
   }catch{}
  }
  return route.fulfill({status:404,body:'Not found'});
 });
 const page=await context.newPage();
 for(const width of [1280,390,320])for(const theme of ['white','black']){
  await page.setViewportSize({width,height:900});
  await page.addInitScript(t=>localStorage.setItem('epik.new.theme',t),theme);
  await page.goto(site+'/new/bobux/',{waitUntil:'networkidle'});
  await page.evaluate(t=>{document.documentElement.dataset.epikTheme=t},theme);
  await page.locator('.bobux-hero img').evaluate(img=>img.decode());
  const cards=await page.locator('.bobux-package').evaluateAll(cards=>cards.map(c=>[c.querySelector('h2').innerText.replace(/\s+/g,' ').trim(),c.querySelector('.bobux-package-price').textContent]));
  assert.deepEqual(cards,expected);
  assert.equal(await page.locator('.bobux-currency-note').count(),6);
  assert.equal(await page.locator('.bobux-support').evaluate(e=>e.getBoundingClientRect().bottom <= document.querySelector('.bobux-packages').getBoundingClientRect().top),true);
  assert.equal(await page.locator('.bobux-terms-link a').getAttribute('href'),'/new/terms/#purchases-and-chargebacks');
  assert.equal(await page.locator('.bobux-package button:disabled').count(),6);
  assert.equal(await page.locator('.bobux-package button').allTextContents().then(a=>a.every(t=>t==='Unavailable')),true);
  assert.equal(await page.locator('.bobux-best-value').count(),2);assert.equal(await page.locator('[data-bobux="400"] .bobux-most-popular').innerText(),'MOST POPULAR');
  assert.equal(await page.locator('[data-bobux="5000"] .bobux-best-value').innerText(),'BEST VALUE');
  const layout=await page.evaluate(()=>{const r=e=>{const b=e.getBoundingClientRect();return {x:b.x,y:b.y,right:b.right,bottom:b.bottom,width:b.width,height:b.height}};return {overflow:document.documentElement.scrollWidth>innerWidth,image:r(document.querySelector('.bobux-hero img')),heading:r(document.querySelector('.bobux-hero h1')),cards:[...document.querySelectorAll('.bobux-package')].map(r),ribbonColor:getComputedStyle(document.querySelector('.bobux-best-value')).backgroundColor};});
  assert.equal(layout.overflow,false);
  assert(layout.image.x>layout.heading.x);
  assert.equal(layout.ribbonColor,'rgb(200, 35, 51)');
  for(const c of layout.cards)assert(c.x>=0&&c.right<=width);
  await page.screenshot({path:'stage123/'+width+'-'+theme+'.png',fullPage:true});
  await page.locator('.bobux-terms-link a').click();
  await page.waitForURL('**/new/terms/#purchases-and-chargebacks');
  await page.locator('#purchases-heading').waitFor({state:'visible'});
  const anchor=await page.locator('#purchases-heading').boundingBox();
  assert(anchor.y>=80 && anchor.y<900);
  assert.equal(await page.locator('#purchases-and-chargebacks').count(),1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:'stage123/terms-'+width+'-'+theme+'.png',fullPage:false});
  results.push({width,theme,cards:cards.length,disabledButtons:6,termsAnchorY:anchor.y,...layout});
 }
 await page.goto(site+'/bobux/',{waitUntil:'networkidle'});
 assert.equal(await page.locator('.bobux-package').count(),6);
 await fs.writeFile('stage123/check-results.json',JSON.stringify({passed:true,scenarios:results,alias:true},null,2));
 console.log(JSON.stringify({passed:true,layouts:results.length,packages:6,alias:true}));
}finally{await browser.close();}
