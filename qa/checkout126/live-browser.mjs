import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {chromium} from '/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';

const site='https://epikblox-website.justusguy421.workers.dev',cache=new Map(),paymentRequests=[],transportErrors=[];
const browser=await chromium.launch({executablePath:process.env.EPIK_CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage','--single-process','--no-zygote'],headless:true});
try{
 const context=await browser.newContext({viewport:{width:1280,height:1000}});
 await context.route('**/*',async route=>{
  const request=route.request(),url=request.url(),u=new URL(url);
  if(/stripe|payment_intents|checkout\/sessions|\/api\/(?:checkout|orders|payments)/.test(url))paymentRequests.push(url);
  if(u.origin!==site)return route.abort();
  if(!['GET','HEAD'].includes(request.method()))return route.fulfill({status:405,body:'Read-only verification'});
  try{
   let promise=cache.get(url);
   if(!promise){promise=(async()=>{const r=await fetch(url,{signal:AbortSignal.timeout(45000)});return {status:r.status,contentType:r.headers.get('content-type')||'application/octet-stream',body:Buffer.from(await r.arrayBuffer())};})();cache.set(url,promise);}
   await route.fulfill(await promise);
  }catch(error){transportErrors.push({path:u.pathname,error:String(error)});await route.abort();}
 });
 const page=await context.newPage();const packages=[];
 for(const [amount,price] of [['80','$0.99'],['400','$4.99'],['800','$9.99'],['1000','$19.99'],['2000','$39.99'],['5000','$59.99']]){
  await page.goto(site+'/new/bobux/',{waitUntil:'domcontentloaded',timeout:60000});
  await page.locator(`.bobux-package[data-bobux="${amount}"] .bobux-purchase126`).click();
  await page.waitForURL('**/new/checkout/?package='+amount);
  await page.locator('[data-checkout-order]').waitFor({state:'visible',timeout:60000});
  assert.equal(await page.title(),'Secure EpikBlox Checkout');
  assert.equal(await page.locator('[data-order-bobux]').textContent(),Number(amount).toLocaleString('en-US')+' Bobux');
  assert.deepEqual(await page.locator('[data-order-price]').allTextContents(),[price,price]);
  assert.equal(await page.locator('#CheckoutContainer126 input:disabled').count(),4);
  assert.equal(await page.locator('.checkout-purchase126').isDisabled(),true);
  assert.equal(await page.locator('#CheckoutContainer126 form').count(),0);
  assert.match(await page.locator('#checkout-unavailable126').innerText(),/All purchases are not available and will not reward Bobux at the time/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  packages.push({bobux:Number(amount),price,checkoutReached:true,purchaseDisabled:true});
 }
 await page.locator('.checkout-product126 img').evaluate(image=>image.decode());
 await page.screenshot({path:'stage126/checkout-live.png',fullPage:true});
 for(const path of ['/new/checkout126.js','/new/checkout126.css']){
  const response=await fetch(site+path);assert.equal(response.status,200);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),await fs.readFile('stage126/assets'+path));
 }
 const post=await fetch(site+'/new/checkout/',{method:'POST'});assert.equal(post.status,405);
 const feed=await (await fetch(site+'/native-desktop/updates/latest.json')).json();assert.equal(feed.version,'0.3.4');
 const me=await(await fetch(site+'/api/me')).json();assert.equal(me.loggedIn,false);
 const search=await(await fetch(site+'/api/search?q=te')).json();assert(Array.isArray(search.players)&&Array.isArray(search.games));
 assert.deepEqual(paymentRequests,[]);assert.deepEqual(transportErrors,[]);
 const result={passed:true,liveWebsite:true,authenticated:false,packages,cardFieldsDisabled:true,noCheckoutForm:true,noPaymentRequests:true,checkoutPostStatus:post.status,assetBytesVerified:true,clientVersion:feed.version,guestSessionOK:true,searchOK:true};
 await fs.writeFile('qa/checkout126/live-results.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
}finally{await browser.close();}
