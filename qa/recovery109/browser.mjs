import fs from 'node:fs/promises';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';
import {createHash,pbkdf2Sync} from 'node:crypto';import {ObjectId} from 'mongodb';
import worker from '../../src/worker.js';import {socialPresentation} from '../../src/social-presentation.js';import {memoryDatabase} from '../../tests/helpers/memory-database.js';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');const root=new URL('../../',import.meta.url).pathname;
const proxy=spawn('python3',[root+'qa/terrain106/proxy.py'],{stdio:'ignore',env:process.env});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:JSON.parse(process.env.CHROMIUM_ARGS||'["--no-sandbox"]'),headless:true});
const pass='fixture-owner-password',newPass='fixture-new-password',salt=Buffer.alloc(16,7),token='s'.repeat(43);
const owner={_id:new ObjectId(),username:'Bustus',usernameKey:'bustus',playerId:4,data:{bobux:42},discord:{id:'123456789012345678',username:'bustus_discord'},discordRevision:1,password:{algorithm:'PBKDF2-HMAC-SHA256',iterations:100000,salt:salt.toString('base64'),hash:pbkdf2Sync(pass,salt,100000,32,'sha256').toString('base64')}};
const db=memoryDatabase({users:[owner],sessions:[{tokenHash:createHash('sha256').update(token).digest('base64url'),userId:owner._id,expiresAt:new Date(Date.now()+3600000)}],siteSettings:[{_id:'registration-v1',enabled:false,revision:1}]});
const botToken='fixture.bot-token-for-local-tests-only',dm=[];const realFetch=globalThis.fetch;
globalThis.fetch=async(url,options)=>{
 if(String(url).startsWith('https://discord.com/api/v10/')){
  assert.equal(options.headers.Authorization,'Bot '+botToken);
  if(String(url).endsWith('/users/@me'))return Response.json({id:'222222222222222222',username:'EpikBloxFixture',bot:true});
  if(String(url).endsWith('/users/@me/channels')){assert.equal(JSON.parse(options.body).recipient_id,owner.discord.id);return Response.json({id:'333333333333333333',type:1});}
  dm.push(JSON.parse(options.body));return Response.json({id:'444444444444444444',channel_id:'333333333333333333'});
 }return realFetch(url,options);
};
const assets={async fetch(req){const u=new URL(req.url);
 if(/^\/(?:new\/)?forgot(?:\/|\/index\.html)?$/.test(u.pathname))return new Response(await fs.readFile(root+'qa/recovery109/forgot-base.html'),{headers:{'Content-Type':'text/html'}});
 if(['/discord-recovery109.js','/discord-recovery109.css','/password-reset.js','/new/client/password-reset.js'].includes(u.pathname))return new Response(await fs.readFile(root+'dist'+u.pathname),{headers:{'Content-Type':u.pathname.endsWith('.css')?'text/css':'application/javascript'}});
 return realFetch('http://127.0.0.1:8091'+u.pathname+u.search,{signal:AbortSignal.timeout(15000)});
}};
const env={USE_DATABASE:cb=>cb(db),ASSETS:assets,MULTIPLAYER_SECRET:'fixture-security-secret-longer-than-thirty-two-characters',DISCORD_CLIENT_ID:'222222222222222222'};
const errors=[];async function context(){const c=await browser.newContext({viewport:{width:1280,height:800}});await c.route('**/*',async route=>{
 const input=route.request(),url=new URL(input.url());if(url.hostname!=='epik.test')return route.abort();
 const req=new Request(input.url(),{method:input.method(),headers:await input.allHeaders(),...(['GET','HEAD'].includes(input.method())?{}:{body:input.postDataBuffer()})});let response;
 if(url.pathname==='/api/games/live')response=new Response('event: activity\ndata: {"games":[]}\n\n',{headers:{'Content-Type':'text/event-stream'}});
 else if(['/api/admin/appeals','/api/admin/player-reports'].includes(url.pathname))response=Response.json({items:[],total:0});
 else if(url.pathname.startsWith('/api/')||/^\/new\/(admin|signup|login|forgot)(\/|$)/.test(url.pathname))response=await socialPresentation(req,await worker.fetch(req,env));
 else response=await assets.fetch(req);
 await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
 });return c;}
try{
 const guest=await context(),forgot=await guest.newPage();forgot.on('pageerror',e=>errors.push(e.message));
 await forgot.goto('https://epik.test/new/forgot/');await forgot.getByText('Discord recovery is not available yet. Use email recovery or contact staff.',{exact:true}).waitFor();assert.equal(await forgot.locator('#discord-recovery-find-button109').isDisabled(),true);
 const adminContext=await context();await adminContext.addCookies([{name:'__Host-epikblox_session',value:token,domain:'epik.test',path:'/',secure:true,httpOnly:true,sameSite:'Lax'}]);const admin=await adminContext.newPage();admin.on('pageerror',e=>errors.push(e.message));
 await admin.goto('https://epik.test/new/admin#discord-recovery-admin109');await admin.locator('#recovery-bot-save109:not([disabled])').waitFor();
 await admin.locator('#recovery-bot-token109').fill(botToken);await admin.locator('#recovery-bot-password109').fill(pass);await admin.locator('#recovery-bot-save109').click();
 await admin.getByText('Connected bot: EpikBloxFixture',{exact:true}).waitFor();assert.equal(await admin.locator('#recovery-bot-token109').inputValue(),'');assert.equal(dm.length,0);
 await forgot.reload();await forgot.locator('#discord-recovery-find-button109:not([disabled])').waitFor();
 await forgot.locator('#discord-recovery-name109').fill('Bustus');await forgot.locator('#discord-recovery-find-button109').click();
 await forgot.getByRole('button',{name:'Send Link to bust**********',exact:true}).waitFor();await forgot.getByRole('button',{name:'Send Link to bust**********',exact:true}).click();
 await forgot.getByText('A password reset link was sent to your linked Discord account. It expires in 15 minutes.',{exact:true}).waitFor();assert.equal(dm.length,1);
 const link=new URL(dm[0].content.match(/<(https:[^>]+)>/)[1]);await forgot.goto('https://epik.test'+link.pathname+link.hash);
 await forgot.locator('#discord-recovery109').waitFor({state:'hidden'});assert.equal(await forgot.locator('#discord-recovery109').isVisible(),false);assert.equal(await forgot.locator('#reset-request').isVisible(),false);
 await forgot.locator('#new-password').fill(newPass);await forgot.locator('#confirm-password').fill(newPass);await forgot.locator('#reset-complete button').click();
 await forgot.getByText('Password reset. Log in with your new password and authenticator if enabled.',{exact:true}).waitFor();assert.equal(db.rows.sessions.length,0);assert.equal(db.rows.passwordResets.length,0);
 const login=await worker.fetch(new Request('https://epik.test/login',{method:'POST',headers:{Origin:'https://epik.test','Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({characterName:'Bustus',password:newPass})}),env);assert.equal(login.status,303);assert.ok(login.headers.get('Set-Cookie'));
 await forgot.goto('https://epik.test/new/forgot/');await forgot.setViewportSize({width:390,height:844});await forgot.locator('#discord-recovery-find-button109:not([disabled])').waitFor();await forgot.locator('#discord-recovery-name109').fill('Bustus');await forgot.locator('#discord-recovery-find-button109').click();await forgot.locator('#discord-recovery-send109:not([hidden])').waitFor();await forgot.locator('#discord-recovery-send109').scrollIntoViewIfNeeded();
 const box=await forgot.locator('#discord-recovery-send109').boundingBox();assert.ok(box.x>=0&&box.x+box.width<=390);
 assert.equal(db.rows.siteSettings.find(x=>x._id==='registration-v1').enabled,false);assert.equal(db.rows.users[0].data.bobux,42);assert.deepEqual(errors,[]);
 if(process.env.EPIK_QA_IMAGE)await forgot.screenshot({path:process.env.EPIK_QA_IMAGE});
 await fs.writeFile(root+'qa/recovery109/browser.json',JSON.stringify({isolatedDatabase:true,discordProvider:'stub; no real Discord DMs sent',missingBotHonest:true,ownerConfiguration:true,maskedButton:true,resetCompleted:true,newPasswordLogin:true,oldSessionsRevoked:true,signupShutdownPreserved:true,mobileViewport:[390,844],errors},null,2));console.log('Discord recovery setup, masked DM request, reset and login passed in isolated browser fixture.');
}finally{globalThis.fetch=realFetch;await browser.close();proxy.kill();}
