import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,pbkdf2Sync} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {ObjectId} from 'mongodb';
import {JSDOM} from 'jsdom';
import worker from '../src/worker.js';
import {normalizeEmail,deliverVerificationEmail} from '../src/account-email.js';
import {setupEmailSettings} from '../epikblox-blank/public/account-email.js';
import {memoryDatabase} from './helpers/memory-database.js';

const origin='https://epik.test',password='test-account-password',secret='test-email-secret-at-least-32-characters',salt=Buffer.alloc(16,2);
const passwordRecord={algorithm:'PBKDF2-HMAC-SHA256',iterations:100000,salt:salt.toString('base64'),hash:pbkdf2Sync(password,salt,100000,32,'sha256').toString('base64')};
function fixture(){
  const user={_id:new ObjectId(),username:'TestPlayer',usernameKey:'testplayer',playerId:45,password:passwordRecord,data:{joinedAt:new Date()}},token='a'.repeat(43);
  const db=memoryDatabase({users:[user],sessions:[{_id:new ObjectId(),userId:user._id,tokenHash:createHash('sha256').update(token).digest('base64url'),expiresAt:new Date(Date.now()+3600000)}]});
  const mail=[],env={USE_DATABASE:cb=>cb(db),MULTIPLAYER_SECRET:secret,EMAIL_FROM:'accounts@example.com',EMAIL:{send:async message=>{mail.push(message);return {messageId:'mail-id'};}}};
  const run=(path,body,options={})=>worker.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{Origin:origin,Cookie:'__Host-epikblox_session='+token,...(body===undefined?{}:{'Content-Type':'application/json'}),...options.headers},...(body===undefined?{}:{body:JSON.stringify(body)})}),env);
  const send=(email='Player+test@example.com',pw=password)=>run('/api/account/email/send',{email,password:pw});
  const code=()=>mail.findLast(message=>message.subject==='Verify your EpikBlox email').text.match(/code is (\d{8})/)[1];
  const verify=(value=code())=>run('/api/account/email/verify',{code:value});
  const login=(identifier,pw=password)=>worker.fetch(new Request(origin+'/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({identifier,password:pw}).toString()}),env);
  return {user,db,mail,env,run,send,code,verify,login};
}
test('email normalization supports plus addresses and rejects headers, oversized and malformed addresses',()=>{
  assert.equal(normalizeEmail(' Player+Tag@Example.COM '),'player+tag@example.com');
  for(const input of [null,'bad','a@localhost','a@@b.com','a..b@c.com','.a@c.com','a.@c.com','a@-bad.com','a@b..com','a@b.com\r\nBcc: other@example.com','x'.repeat(65)+'@example.com','a@'+'x'.repeat(64)+'.com'])assert.equal(normalizeEmail(input),null,String(input));
});
test('real account flow requires inbox proof before email login; codes are hashed, private and single-use',async()=>{
  const s=fixture();assert.equal((await s.login('Player+test@example.com')).headers.get('Location'),'/login?error=invalid_login');
  const sent=await s.send(),body=await sent.json();assert.equal(sent.status,200);assert.equal(body.sent,true);assert.equal(s.mail.length,1);
  assert.ok(!JSON.stringify(body).includes(s.code()));assert.ok(!JSON.stringify(s.db.rows.emailVerifications).includes(s.code()));assert.equal(s.db.rows.users[0].emailKey,undefined);
  assert.equal((await s.login('Player+test@example.com')).headers.get('Location'),'/login?error=invalid_login');
  const verified=await s.verify();assert.equal(verified.status,200);assert.equal((await verified.json()).verified,true);
  assert.equal(s.db.rows.users[0].email,'player+test@example.com');assert.ok(s.db.rows.users[0].emailVerifiedAt instanceof Date);assert.equal(s.db.rows.emailVerifications.length,0);
  assert.equal((await s.verify()).status,400);
  const signedIn=await s.login('PLAYER+TEST@EXAMPLE.COM');assert.equal(signedIn.headers.get('Location'),'/');assert.match(signedIn.headers.get('Set-Cookie'),/HttpOnly; Secure; SameSite=Lax/);
  assert.equal((await s.login('TestPlayer')).headers.get('Location'),'/');
  assert.equal((await s.login('player+test@example.com','wrong')).headers.get('Location'),'/login?error=invalid_login');
  const status=await (await s.run('/api/account/email')).json();assert.deepEqual(status,{email:'player+test@example.com',verified:true,pendingEmail:null,deliveryAvailable:true});
  assert.ok(!JSON.stringify(await (await s.run('/api/me')).json()).includes('player+test@'));
  assert.ok(!JSON.stringify(await (await s.run('/api/members')).json()).includes('player+test@'));
});
test('verification needs authentication, same-origin JSON and the current password',async()=>{
  const s=fixture();assert.equal((await s.run('/api/account/email/send',{email:'a@b.com',password},{headers:{Cookie:''}})).status,401);
  assert.equal((await s.run('/api/account/email/send',{email:'a@b.com',password},{headers:{Origin:'https://other.test'}})).status,403);
  assert.equal((await s.run('/api/account/email/send',{email:'a@b.com',password},{headers:{'Content-Type':'text/plain'}})).status,415);
  assert.equal((await s.send('a@b.com','wrong')).status,400);assert.equal((await s.send('bad')).status,400);
  assert.equal((await s.run('/api/account/email/send',{email:'a@b.com',password,large:'x'.repeat(1024)})).status,400);
  assert.equal(s.mail.length,0);assert.equal(s.db.rows.emailVerifications?.length||0,0);
});
test('no sender and provider failure never claim sent or mark an address verified',async()=>{
  for(const failure of ['unconfigured','rejected']){
    const s=fixture();if(failure==='unconfigured')delete s.env.EMAIL;
    else s.env.EMAIL.send=async()=>{throw Error('private provider error');};
    const response=await s.send(),body=await response.json();assert.equal(response.status,503);assert.equal(body.sent,undefined);assert.ok(!JSON.stringify(body).includes('private provider'));
    assert.equal(s.db.rows.users[0].emailKey,undefined);assert.equal(s.db.rows.emailVerifications?.length||0,0);
  }
});
test('verification explains provider setup failures without exposing provider payloads or marking delivery successful',async t=>{
  const cases=[
    [403,'validation_error','You can only send testing emails to your own email address.','test sender'],
    [403,'validation_error','The example.com domain is not verified.','sender has not been verified'],
    [401,'validation_error','API key is invalid','RESEND_API_KEY'],
    [429,'rate_limit_exceeded','Too many requests','wait a minute'],
    [429,'daily_quota_exceeded','Daily email quota exceeded','sending limit']
  ];
  for(const [status,name,message,expected] of cases){
    const s=fixture();delete s.env.EMAIL;s.env.RESEND_API_KEY='  server-only-fixture-key  ';
    const logs=[];t.mock.method(console,'error',value=>logs.push(value));
    t.mock.method(globalThis,'fetch',async(url,options)=>{assert.equal(options.headers.Authorization,'Bearer server-only-fixture-key');return Response.json({name,message:message+' private@example.test secret-fixture'},{status});});
    const response=await s.send(),body=await response.json();assert.equal(response.status,503);assert.ok(body.error.includes(expected),body.error);
    assert.equal(body.sent,undefined);assert.equal(s.db.rows.emailVerifications?.length||0,0);assert.equal(s.db.rows.users[0].emailKey,undefined);
    for(const value of ['private@example.test','secret-fixture'])assert.ok(!JSON.stringify([body,logs]).includes(value));
    t.mock.restoreAll();
  }
});
test('publishing preserves dashboard email configuration instead of forcing the test sender',()=>{
  const config=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url),'utf8'));
  assert.equal(config.keep_vars,true);assert.equal(config.vars.EMAIL_FROM,undefined);
});
test('resend invalidates old codes, cooldown is atomic and expired/exhausted codes cannot verify',async()=>{
  const s=fixture();const first=await Promise.all([s.send(),s.send()]);assert.deepEqual(first.map(r=>r.status).sort(),[200,429]);assert.equal(s.mail.length,1);
  const oldCode=s.code();s.db.rows.emailVerifications[0].createdAt=new Date(Date.now()-61000);
  assert.equal((await s.send('replacement@example.com')).status,200);
  assert.equal((await s.verify(oldCode)).status,400);assert.equal(s.db.rows.users[0].emailKey,undefined);
  const current=s.code();s.db.rows.emailVerifications[0].expiresAt=new Date(Date.now()-1);assert.equal((await s.verify(current)).status,400);
  s.db.rows.emailVerifications[0].expiresAt=new Date(Date.now()+60000);
  const wrong=current==='00000000'?'11111111':'00000000';
  for(let i=0;i<4;i++)assert.equal((await s.verify(wrong)).status,400);
  assert.equal(s.db.rows.emailVerifications[0].attempts,5);assert.equal((await s.verify(current)).status,400);
});
test('a replacement retains the previous email until verified; each address belongs to one account',async()=>{
  const s=fixture();Object.assign(s.db.rows.users[0],{email:'old@example.com',emailKey:'old@example.com',emailVerifiedAt:new Date()});
  assert.equal((await s.send('new@example.com')).status,200);assert.equal((await s.login('old@example.com')).headers.get('Location'),'/');assert.equal((await s.login('new@example.com')).headers.get('Location'),'/login?error=invalid_login');
  await s.verify();assert.equal((await s.login('new@example.com')).headers.get('Location'),'/');assert.equal((await s.login('old@example.com')).headers.get('Location'),'/login?error=invalid_login');
  await s.db.collection('users').insertOne({_id:new ObjectId(),username:'Another',usernameKey:'another',playerId:46,email:'taken@example.com',emailKey:'taken@example.com',emailVerifiedAt:new Date()});
  assert.equal((await s.send('taken@example.com')).status,409);
});
test('concurrent verification claims cannot steal an address or roll back a completed verification',async()=>{
  const s=fixture();await s.send('claimed@example.com');
  await s.db.collection('users').insertOne({_id:new ObjectId(),username:'OtherPlayer',usernameKey:'otherplayer',playerId:46,email:'claimed@example.com',emailKey:'claimed@example.com',emailVerifiedAt:new Date()});
  assert.equal((await s.verify()).status,409);assert.equal(s.db.rows.users[0].emailKey,undefined);assert.equal(s.db.rows.users[1].emailKey,'claimed@example.com');
  const fresh=fixture();await fresh.send();const responses=await Promise.all([fresh.verify(),fresh.verify()]);assert.deepEqual(responses.map(r=>r.status).sort(),[200,400]);
});
test('a code is bound to its account and cannot be confirmed by a different session',async()=>{
  const s=fixture();await s.send();const another={_id:new ObjectId(),username:'Second',usernameKey:'second',playerId:46,password:passwordRecord};await s.db.collection('users').insertOne(another);
  const session=s.db.rows.sessions[0];session.userId=another._id;
  assert.equal((await s.verify()).status,400);assert.ok(s.db.rows.users.every(user=>!user.emailKey));
});
test('email and username aliases share login throttling, including portable email login',async t=>{
  const now=Math.floor(Date.now()/300000)*300000+60000;t.mock.method(Date,'now',()=>now);
  const s=fixture();Object.assign(s.db.rows.users[0],{email:'player@example.com',emailKey:'player@example.com',emailVerifiedAt:new Date()});
  for(let i=0;i<10;i++)assert.equal((await s.login(i%2?'player@example.com':'TestPlayer','wrong')).status,303);
  assert.equal((await s.login('player@example.com')).status,429);
  const response=await worker.fetch(new Request(origin+'/api/portable',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:'/login',method:'POST',contentType:'application/x-www-form-urlencoded',body:new URLSearchParams({email:'player@example.com',password}).toString()})}),s.env);
  assert.equal((await response.json()).status,429);
});
test('portable account API verifies codes with an explicit session and does not use ambient cookies',async()=>{
  const s=fixture();const portable=async(path,body,token)=>worker.fetch(new Request(origin+'/api/portable',{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{Cookie:'__Host-epikblox_session='+'a'.repeat(43)})},body:JSON.stringify({path,method:body===undefined?'GET':'POST',...(body===undefined?{}:{body:JSON.stringify(body)})})}),s.env);
  assert.equal((await (await portable('/api/account/email')).json()).status,401);
  assert.equal((await (await portable('/api/account/email/send',{email:'proxy@example.com',password},'a'.repeat(43))).json()).status,200);
  assert.equal((await (await portable('/api/account/email/verify',{code:s.code()},'a'.repeat(43))).json()).status,200);
});
test('hourly sends are limited even when the cooldown has passed',async()=>{
  const s=fixture();for(let i=0;i<6;i++){assert.equal((await s.send()).status,200);s.db.rows.emailVerifications[0].createdAt=new Date(Date.now()-61000);}
  const blocked=await s.send();assert.equal(blocked.status,429);assert.equal(s.mail.length,6);assert.ok(Number(blocked.headers.get('Retry-After'))>0);
});
test('Resend transport uses server credentials and an idempotency key; rejected responses fail closed',async t=>{
  let calls=0;const env={EMAIL_FROM:'accounts@example.com',RESEND_API_KEY:'server-only-fixture-key'};
  t.mock.method(globalThis,'fetch',async(url,options)=>{calls++;assert.equal(url,'https://api.resend.com/emails');assert.equal(options.headers.Authorization,'Bearer server-only-fixture-key');assert.equal(options.headers['Idempotency-Key'],'epikblox-verify/request-id');const data=JSON.parse(options.body);assert.deepEqual(data.to,['inbox@example.com']);assert.match(data.text,/12345678/);return calls===1?Response.json({id:'delivery-id'}):Response.json({message:'rejected'},{status:403});});
  await deliverVerificationEmail(env,'inbox@example.com','12345678','request-id');
  await assert.rejects(deliverVerificationEmail(env,'inbox@example.com','12345678','request-id'));
});
test('account UI sends the password, clears sensitive fields, shows pending state and confirms verification',async()=>{
  const html=readFileSync(new URL('../epikblox-blank/public/account/index.html',import.meta.url),'utf8'),dom=new JSDOM(html),doc=dom.window.document,ticks=[];let now=1000;
  const calls=[],fetch=async(path,options)=>{
    calls.push({path,options});
    if(path==='/api/account/email')return Response.json({verified:false,email:null,pendingEmail:null,deliveryAvailable:true});
    if(path.endsWith('/send')){assert.deepEqual(JSON.parse(options.body),{email:'player@example.com',password:'current-password'});return Response.json({sent:true,pendingEmail:'player@example.com',retryAfter:60});}
    return Response.json({verified:true,email:'player@example.com',pendingEmail:null});
  };
  await setupEmailSettings({document:doc,fetch,now:()=>now,setInterval:fn=>{ticks.push(fn);return 1;},clearInterval:()=>{}});
  doc.getElementById('email-address').value='player@example.com';doc.getElementById('email-password').value='current-password';
  doc.getElementById('email-form').dispatchEvent(new dom.window.Event('submit',{cancelable:true}));await new Promise(resolve=>setImmediate(resolve));
  assert.equal(doc.getElementById('email-password').value,'');assert.equal(doc.getElementById('email-verify-form').hidden,false);assert.equal(doc.getElementById('email-send').disabled,true);assert.match(doc.getElementById('email-message').textContent,/email sent/i);
  now+=61000;ticks[0]();assert.equal(doc.getElementById('email-send').disabled,false);
  doc.getElementById('email-code').value='12345678';doc.getElementById('email-verify-form').dispatchEvent(new dom.window.Event('submit',{cancelable:true}));await new Promise(resolve=>setImmediate(resolve));
  assert.equal(doc.getElementById('email-verify-form').hidden,true);assert.match(doc.getElementById('email-summary').textContent,/Verified: player@example.com/);assert.equal(doc.getElementById('email-code').value,'');assert.equal(calls.length,3);dom.window.close();
});
