import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from '/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
import {header124HTML} from '../../src/header124.js';

const root=process.cwd(),site='https://epikblox-website.justusguy421.workers.dev';
const browser=await chromium.launch({executablePath:process.env.EPIK_CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage','--single-process','--no-zygote'],headless:true});
const results=[],payments=[];
try{
 const context=await browser.newContext();
 await context.route('**/*',async route=>{
  const request=route.request(),u=new URL(request.url());let name=u.pathname;
  if(/stripe|payment_intents|checkout\/sessions|\/api\/(?:checkout|orders|payments)/.test(request.url()))payments.push(request.url());
  if(u.origin!==site)return route.abort();
  if(name.startsWith('/api/'))return route.fulfill({contentType:'application/json',body:JSON.stringify(name==='/api/me'?{loggedIn:false}:{items:[],friends:[],games:[]})});
  if(!path.extname(name))name=name.replace(/\/$/,'')+'/index.html';
  for(const base of ['stage126/assets','client/runtime-snapshot','dist','epikblox-blank/public']){
   try{
    let bytes=await fs.readFile(path.join(root,base,name));
    if(name.endsWith('.html')){
     let html=bytes.toString();
     html=html.replace(/<div class="site-auth">[\s\S]*?<\/form><\/div><\/div>/g,'<div class="site-auth"><span data-guest><a href="/new/signup">Sign Up</a></span><div data-member hidden></div></div>');
     html=header124HTML(html).replace('</head>','<link rel="stylesheet" href="/new/search125.css"><script type="module" src="/new/search125.js"></script></head>');
     bytes=Buffer.from(html);
    }
    return route.fulfill({body:bytes,contentType:({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'})[path.extname(name)]||'application/octet-stream'});
   }catch{}
  }
  return route.fulfill({status:404,body:'Not found'});
 });
 for(const width of [1280,900,768,390,320])for(const theme of ['white','black']){
  const page=await context.newPage();await page.setViewportSize({width,height:1000});
  await page.addInitScript(t=>localStorage.setItem('epik.new.theme',t),theme);
  await page.goto(site+'/new/bobux/',{waitUntil:'networkidle'});
  assert.equal(await page.locator('.bobux-purchase126').count(),6);
  assert.equal(await page.locator('.bobux-best-value').count(),2);
  const links=await page.locator('.bobux-purchase126').evaluateAll(els=>els.map(e=>e.getAttribute('href')));
  assert.deepEqual(links,['80','400','800','1000','2000','5000'].map(q=>'/new/checkout/?package='+q));
  await page.locator('.bobux-purchase126').nth(1).click();await page.waitForURL('**/new/checkout/?package=400');
  await page.locator('[data-checkout-order]').waitFor({state:'visible'});
  assert.equal(await page.title(),'Secure EpikBlox Checkout');
  assert.equal(await page.locator('[data-order-bobux]').textContent(),'400 Bobux');
  assert.deepEqual(await page.locator('[data-order-price]').allTextContents(),['$4.99','$4.99']);
  assert.equal(await page.locator('[data-order-ribbon]').textContent(),'Most Popular');
  assert.equal(await page.locator('#checkout-unavailable126').innerText(),'All purchases are not available and will not reward Bobux at the time.');
  assert.equal(await page.locator('#CheckoutContainer126 input:disabled').count(),4);
  assert.equal(await page.locator('#CheckoutContainer126 input[name]').count(),0);
  assert.equal(await page.locator('#CheckoutContainer126 form').count(),0);
  assert.equal(await page.locator('.checkout-purchase126').isDisabled(),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  const payment=await page.locator('.checkout-payment126').boundingBox(),order=await page.locator('.checkout-order126').boundingBox(),bottom=await page.locator('.checkout-bottom126').boundingBox();
  if(width>=900){assert(payment.x<order.x);assert(Math.abs(payment.y-order.y)<2);}
  else {assert(order.y<payment.y);}
  assert(bottom.y>=payment.y+payment.height-1);assert(bottom.y>=order.y+order.height-1);
  await page.locator('.checkout-product126 img').evaluate(img=>img.decode());
  if([1280,390].includes(width))await page.screenshot({path:`stage126/checkout-${width}-${theme}.png`,fullPage:true});
  if(width===1280&&theme==='white'){
   for(const [amount,price] of [['80','$0.99'],['400','$4.99'],['800','$9.99'],['1000','$19.99'],['2000','$39.99'],['5000','$59.99']]){
    await page.goto(site+'/new/bobux/',{waitUntil:'networkidle'});
    await page.locator(`.bobux-package[data-bobux="${amount}"] a`).click();await page.waitForURL('**/new/checkout/?package='+amount);
    await page.locator('[data-checkout-order]').waitFor({state:'visible'});
    assert.deepEqual(await page.locator('[data-order-price]').allTextContents(),[price,price]);
    assert.equal(await page.locator('.checkout-purchase126').isDisabled(),true);
   }
   for(const query of ['', '?package=invalid','?package=__proto__','?package=80&package=400']){
    await page.goto(site+'/new/checkout/'+query,{waitUntil:'networkidle'});
    assert.equal(await page.locator('[data-checkout-empty]').isVisible(),true);
    assert.equal(await page.locator('[data-checkout-order]').isVisible(),false);
   }
   await page.goto(site+'/new/checkout/?package=400&price=0',{waitUntil:'networkidle'});
   assert.equal(await page.locator('[data-order-price]').first().textContent(),'$4.99');
   assert.equal(await page.locator('.checkout-terms126 a').getAttribute('href'),'/new/terms/#purchases-and-chargebacks');
  }
  results.push({width,theme,packageNavigation:true,disabledCardFields:true,disabledPurchase:true,orderPlacement:true,noOverflow:true});
  await page.close();console.log('Passed',width,theme);
 }
 assert.deepEqual(payments,[]);
 await fs.writeFile('qa/checkout126/browser-results.json',JSON.stringify({passed:true,fixtureSession:true,layouts:results,allSixPackageLinks:true,exactPrices:true,invalidPackagesHandled:true,queryPriceOverrideIgnored:true,noPaymentRequests:true,noCardCollection:true},null,2)+'\n');
}finally{await browser.close();}
