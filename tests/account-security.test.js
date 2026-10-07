import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,pbkdf2Sync} from 'node:crypto';
import {ObjectId} from 'mongodb';
import {memoryDatabase} from './helpers/memory-database.js';
import {totp,encryptSecret,decryptSecret,tokenHash} from '../src/totp.js';
import {brandedMessage,MAIL_LOGO} from '../src/account-mail.js';
import worker from '../src/worker.js';

const origin='https://epik.test',password='security-test-password',salt=Buffer.alloc(16,4),token='a'.repeat(43),secret='security-fixture-secret-longer-than-32-chars';
function fixture(){
  const user={_id:new ObjectId(),username:'TestPlayer',usernameKey:'testplayer',playerId:4,email:'player@example.com',emailKey:'player@example.com',emailVerifiedAt:new Date(),password:{algorithm:'PBKDF2-HMAC-SHA256',iterations:100000,salt:salt.toString('base64'),hash:pbkdf2Sync(password,salt,100000,32,'sha256').toString('base64')},data:{isAlphaUser:true}};
  const db=memoryDatabase({users:[user],sessions:[{userId:user._id,tokenHash:createHash('sha256').update(token).digest('base64url'),expiresAt:new Date(Date.now()+3600000)}]}),mail=[],env={USE_DATABASE:cb=>cb(db),MULTIPLAYER_SECRET:secret,EMAIL_FROM:'accounts@example.com',EMAIL:{send:async message=>{mail.push(message);return {messageId:'message-id'};}}};
  const run=(path,body,headers={})=>worker.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{Origin:origin,Cookie:'__Host-epikblox_session='+token,...(body===undefined?{}:{'Content-Type':'application/json'}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})}),env);
  const security=(action,code)=>run('/api/account/security/'+action,{password,code});
  const login=twoFactorCode=>worker.fetch(new Request(origin+'/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({identifier:'player@example.com',password,twoFactorCode:twoFactorCode||''}).toString()}),env);
  return {user,db,env,mail,run,security,login};
}
test('authenticator algorithm matches RFC 6238 SHA-1 vectors and encryption binds a secret to its account',async()=>{
  const secret='GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  for(const [time,code] of [[59,'94287082'],[1111111109,'07081804'],[1111111111,'14050471'],[1234567890,'89005924'],[2000000000,'69279037'],[20000000000,'65353130']])assert.equal(await totp(secret,Math.floor(time/30),8),code);
  const env={MULTIPLAYER_SECRET:'long-fixture-encryption-secret-for-test'},record=await encryptSecret(env,'first',secret);assert.ok(!JSON.stringify(record).includes(secret));assert.equal(await decryptSecret(env,'first',record),secret);await assert.rejects(decryptSecret(env,'other',record));
});
test('authenticator setup requires password and verified email; secrets are absent from status and badges are earned',async()=>{
  const s=fixture();const status=await (await s.run('/api/account/security')).json();assert.equal(status.twoFactorEnabled,false);assert.deepEqual(status.badges.map(b=>b.name),['Alpha Tester','Email Verified']);assert.ok(!JSON.stringify(status).includes('player@example.com'));
  assert.equal((await s.run('/api/account/security/setup',{password:'wrong'})).status,400);
  s.db.rows.users[0].emailVerifiedAt=null;assert.equal((await s.security('setup')).status,400);
  s.db.rows.users[0].emailVerifiedAt=new Date();const setup=await (await s.security('setup')).json();assert.match(setup.secret,/^[A-Z2-7]{32}$/);assert.match(setup.uri,/^otpauth:\/\/totp\/EpikBlox/);assert.ok(!JSON.stringify(s.db.rows.twoFactorSetups).includes(setup.secret));
  assert.equal((await s.security('enable','invalid')).status,400);
});
test('two-factor login rejects missing/replayed codes, recovery codes work once and email changes require a factor',async()=>{
  const s=fixture(),setup=await (await s.security('setup')).json(),code=await totp(setup.secret,Math.floor(Date.now()/30000));
  await s.db.collection('sessions').insertOne({userId:s.user._id,tokenHash:'other-session',expiresAt:new Date(Date.now()+60000)});
  const enabled=await (await s.security('enable',code)).json();assert.equal(enabled.recoveryCodes.length,8);assert.equal(s.db.rows.sessions.length,1);assert.equal(s.db.rows.sessions[0].credentialVersion,1);
  assert.ok(!JSON.stringify(s.db.rows.users).includes(setup.secret));assert.ok(!JSON.stringify(s.db.rows.users).includes(enabled.recoveryCodes[0]));
  assert.equal((await s.login()).headers.get('Location'),'/login?error=invalid_factor');assert.equal((await s.login(code)).headers.get('Location'),'/login?error=invalid_factor');
  assert.equal((await s.login(enabled.recoveryCodes[0])).headers.get('Location'),'/');assert.equal((await s.login(enabled.recoveryCodes[0])).headers.get('Location'),'/login?error=invalid_factor');
  assert.equal((await s.run('/api/account/email/send',{email:'replacement@example.com',password})).status,400);
  const email=await s.run('/api/account/email/send',{email:'replacement@example.com',password,twoFactorCode:enabled.recoveryCodes[1]});assert.equal(email.status,200);
  assert.equal((await s.security('disable','wrong')).status,400);assert.equal((await s.security('disable',enabled.recoveryCodes[2])).status,200);assert.equal(s.db.rows.users[0].twoFactor.enabled,false);assert.equal(s.db.rows.sessions.length,1);
  // This scenario has used ten credential checks; test the disabled login separately from the shared throttle.
  await s.db.collection('loginAttempts').deleteMany({});assert.equal((await s.login()).headers.get('Location'),'/');
});
test('password reset links are secret, expire, are single-use, revoke sessions and preserve two-factor protection',async()=>{
  const s=fixture();s.db.rows.users[0].twoFactor={enabled:true,version:'fixture',secret:{iv:'encrypted',cipher:'encrypted'},recoveryHashes:[]};
  const requested=await (await s.run('/api/password-reset/request',{email:'PLAYER@example.com'})).json();assert.equal(requested.requested,true);assert.ok(!JSON.stringify(requested).includes('#token='));assert.equal(s.mail.length,1);
  const resetToken=s.mail[0].text.match(/#token=([A-Za-z0-9_-]{43})/)[1];assert.ok(!JSON.stringify(s.db.rows.passwordResets).includes(resetToken));assert.match(s.mail[0].html,/epikblox-original.png/);
  const hash=await tokenHash(resetToken);s.db.rows.passwordResets[0].expiresAt=new Date(Date.now()-1);assert.equal((await s.run('/api/password-reset/complete',{token:resetToken,password:'new-password-123'})).status,400);
  s.db.rows.passwordResets[0].expiresAt=new Date(Date.now()+60000);
  await s.db.collection('emailVerifications').insertOne({_id:s.user._id,requestId:'pending'});await s.db.collection('twoFactorSetups').insertOne({_id:s.user._id,requestId:'pending'});
  const reset=await s.run('/api/password-reset/complete',{token:resetToken,password:'new-password-123'});assert.equal(reset.status,200);assert.equal(s.db.rows.sessions.length,0);assert.equal(s.db.rows.passwordResets.length,0);assert.equal(s.db.rows.emailVerifications.length,0);assert.equal(s.db.rows.twoFactorSetups.length,0);assert.equal(s.db.rows.users[0].twoFactor.enabled,true);assert.equal(s.db.rows.users[0].credentialVersion,1);
  assert.equal((await s.run('/api/password-reset/complete',{token:resetToken,password:'another-password'})).status,400);assert.notEqual(hash,resetToken);
  // Even an old login that writes its session after the reset cannot regain access.
  await s.db.collection('sessions').insertOne({userId:s.user._id,tokenHash:await tokenHash(token),credentialVersion:0,expiresAt:new Date(Date.now()+60000)});
  assert.equal((await (await s.run('/api/me')).json()).loggedIn,false);
});
test('reset request responses do not expose account existence; stale addresses cannot reset an account',async()=>{
  const s=fixture();const existing=await (await s.run('/api/password-reset/request',{email:'player@example.com'})).json(),unknown=await (await s.run('/api/password-reset/request',{email:'missing@example.com'})).json();assert.deepEqual(existing,unknown);assert.equal(s.mail.length,1);
  const token=s.mail[0].text.match(/#token=([A-Za-z0-9_-]{43})/)[1];s.db.rows.users[0].emailKey='replacement@example.com';assert.equal((await s.run('/api/password-reset/complete',{token,password:'replacement-password'})).status,400);
  assert.equal((await s.run('/api/password-reset/complete',{token,password:'short'})).status,400);
  assert.equal((await s.run('/api/password-reset/request',{email:'player@example.com'},{Origin:'https://other.test'})).status,403);
});
test('email branding escapes content and uses the original yellow logo',()=>{
  const message=brandedMessage({title:'Security <test>',body:'text <script>bad()</script>',code:'12345678'});assert.ok(message.html.includes(MAIL_LOGO));assert.ok(!message.html.includes('EpicBloxLogo.png'));assert.ok(!message.html.includes('<script>'));assert.ok(message.html.includes('&lt;script&gt;'));assert.match(message.text,/12345678/);
});
