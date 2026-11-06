// Isolated, actual Worker handlers + actual admin UI. No live account changes.
import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';import {ObjectId} from 'mongodb';
import worker from '../../src/worker.js';import {memoryDatabase} from '../../tests/helpers/memory-database.js';
import {SIGNUP_CLOSED_MESSAGE} from '../../src/registration-policy.js';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=new URL('../../',import.meta.url).pathname;
const proxy=spawn('python3',[root+'qa/terrain106/proxy.py'],{stdio:'ignore',env:process.env});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:JSON.parse(process.env.CHROMIUM_ARGS||'["--no-sandbox"]'),headless:true});
const owner={_id:new ObjectId(),username:'Bustus',usernameKey:'bustus',playerId:4,data:{}};
const token='s'.repeat(43),db=memoryDatabase({users:[owner],sessions:[{tokenHash:createHash('sha256').update(token).digest('base64url'),userId:owner._id,expiresAt:new Date(Date.now()+3600000)}]});
const assets={async fetch(req){const u=new URL(req.url);if(u.pathname.startsWith('/admin-signups108.'))return new Response(await fs.readFile(root+'dist'+u.pathname),{headers:{'Content-Type':u.pathname.endsWith('.css')?'text/css':'application/javascript'}});return fetch('http://127.0.0.1:8091'+u.pathname+u.search,{signal:AbortSignal.timeout(10000)});}};
const env={USE_DATABASE:cb=>cb(db),ASSETS:assets};const errors=[];
async function context(options={}){
 const c=await browser.newContext(options);await c.route('**/*',async route=>{
  const input=route.request(),url=new URL(input.url());
  if(url.hostname!=='epik.test')return route.abort();
  const req=new Request(input.url(),{method:input.method(),headers:await input.allHeaders(),...(['GET','HEAD'].includes(input.method())?{}:{body:input.postDataBuffer()})});
  let response;
  if(url.pathname==='/api/games/live')response=new Response('event: activity\ndata: {"games":[]}\n\n',{headers:{'Content-Type':'text/event-stream'}});
  else if(url.pathname==='/api/admin/appeals')response=Response.json({items:[],total:0});
  else if(url.pathname==='/api/admin/player-reports')response=Response.json({items:[],total:0});
  else if(url.pathname.startsWith('/api/')||/^\/new\/(admin|signup|login)(\/|$)/.test(url.pathname))response=await worker.fetch(req,env);
  else response=await assets.fetch(req);
  await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
 });return c;
}
try{
 const c=await context({viewport:{width:1280,height:800}});await c.addCookies([{name:'__Host-epikblox_session',value:token,domain:'epik.test',path:'/',secure:true,httpOnly:true,sameSite:'Lax'}]);
 const page=await c.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.goto('https://epik.test/new/admin',{waitUntil:'domcontentloaded'});
 await page.locator('.admin-nav a[href="#signup-controls108"]').click();
 await page.getByRole('button',{name:'Disable signups',exact:true}).waitFor({timeout:120000});
 await page.getByRole('button',{name:'Disable signups',exact:true}).click();
 await page.getByText('New account creation is blocked.',{exact:true}).waitFor();
 assert.equal(db.rows.siteSettings[0].enabled,false);
 const guest=await context({javaScriptEnabled:false});const signupPage=await guest.newPage();
 const denied=await signupPage.goto('https://epik.test/new/signup');assert.equal(denied.status(),403);
 assert.equal(await signupPage.locator('[role=alert]').textContent(),SIGNUP_CLOSED_MESSAGE);
 assert.equal(await signupPage.locator('form').count(),0);
 await page.reload({waitUntil:'domcontentloaded'});await page.getByRole('button',{name:'Enable signups',exact:true}).waitFor();
 await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'Enable signups',exact:true}).scrollIntoViewIfNeeded();
 const box=await page.getByRole('button',{name:'Enable signups',exact:true}).boundingBox();assert.ok(box.width>100&&box.x>=0&&box.x+box.width<=390);
 await page.getByRole('button',{name:'Enable signups',exact:true}).click();
 await page.getByText('New accounts can be created again.',{exact:true}).waitFor();assert.equal(db.rows.siteSettings[0].enabled,true);
 const opened=await signupPage.reload();assert.equal(opened.status(),200);assert.equal(await signupPage.locator('form[action="/new/signup"]').count(),1);
 assert.equal(db.rows.users.length,1);assert.equal(db.rows.moderation_log.length,2);assert.deepEqual(errors,[]);
 await fs.writeFile(root+'qa/signup108/browser.json',JSON.stringify({isolatedDatabase:true,desktop:[1280,800],mobileViewport:[390,844],disabledFromAdmin:true,retainedAfterReload:true,disabledWithoutJavascript:true,reopenedFromAdmin:true,accountsCreated:0,auditRecords:2,errors},null,2));
 console.log('Admin disable/reload/enable and no-JavaScript signup denial passed.');
}finally{await browser.close();proxy.kill();}
