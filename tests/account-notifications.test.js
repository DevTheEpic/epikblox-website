import test from 'node:test';
import assert from 'node:assert/strict';
import {pbkdf2Sync} from 'node:crypto';
import {ObjectId} from 'mongodb';
import worker,{EpikApi} from '../src/worker.js';
import {handleAdmin} from '../src/moderation.js';
import {brandedMessage,MAIL_LOGO} from '../src/account-mail.js';
import {queueLoginEmail,queueBanEmail,flushAccountEmails} from '../src/account-notifications.js';
import {signModerationRequest} from '../multiplayer-server/moderation-auth.js';
import {memoryDatabase} from './helpers/memory-database.js';

const origin='https://epik.test',password='notification-test-password',secret='notification-test-secret-more-than-32-characters';
function fixture(){
  const salt=Buffer.alloc(16,8),user={_id:new ObjectId(),playerId:45,username:'TestPlayer',usernameKey:'testplayer',email:'player@example.com',emailKey:'player@example.com',emailVerifiedAt:new Date(),password:{algorithm:'PBKDF2-HMAC-SHA256',iterations:100000,salt:salt.toString('base64'),hash:pbkdf2Sync(password,salt,100000,32,'sha256').toString('base64')}};
  const owner={_id:new ObjectId(),playerId:4,username:'Bustus',usernameKey:'bustus'},db=memoryDatabase({users:[user,owner]}),mail=[];
  const env={USE_DATABASE:cb=>cb(db),MULTIPLAYER_SECRET:secret,EMAIL_FROM:'accounts@example.com',EMAIL:{send:async message=>{mail.push(message);return {messageId:'accepted'};}}};
  const useDatabase=(_,cb)=>cb(db),login=(pw=password,context)=>worker.fetch(new Request(origin+'/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({identifier:user.username,password:pw}).toString()}),env,context);
  const ban=(body={action:'ban',playerId:45,reason:'Spam',note:'Please stop spamming.\nYou may appeal.',duration:3600},actor=owner,context)=>handleAdmin(new Request(origin+'/api/admin/action',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)}),env,async()=>actor,useDatabase,async()=>{},context);
  return {user,owner,db,mail,env,useDatabase,login,ban};
}
test('all account email templates use yellow and blue, original logo, escaped notes and a useful footer',()=>{
  const message=brandedMessage({title:'Ban <notice>',body:'Example',details:[{label:'Moderator note',value:'first\n<script>bad()</script>'}],footer:'Appeal this ban.'});
  assert.match(message.html,/#ffd84d/);assert.match(message.html,/#1767b6/);assert.ok(message.html.includes(MAIL_LOGO));
  assert.doesNotMatch(message.html,/#66348b|#f49a36|<script>/);assert.match(message.html,/first<br>&lt;script&gt;/);
  assert.match(message.text,/Moderator note: first\n<script>/);assert.doesNotMatch(message.text,/ignore this email/);
});
test('only completed logins send a notice, including username login; authentication secrets never enter email',async()=>{
  const s=fixture();assert.equal((await s.login('wrong')).headers.get('Location'),'/login?error=invalid_login');assert.equal(s.mail.length,0);
  const response=await s.login();assert.equal(response.headers.get('Location'),'/');assert.equal(s.mail.length,1);
  assert.match(s.mail[0].subject,/New login/);assert.deepEqual(s.mail[0].to,['player@example.com']);assert.match(s.mail[0].text,/Character: TestPlayer/);assert.match(s.mail[0].text,/reset your password/);
  assert.doesNotMatch(JSON.stringify(s.db.rows.accountMail)+JSON.stringify(s.mail),/notification-test-password|PBKDF2|__Host-epikblox_session/);
  const cookie=response.headers.get('Set-Cookie').match(/session=([^;]+)/)[1];assert.ok(!JSON.stringify(s.mail).includes(cookie));
});
test('login returns without waiting for a slow mail provider, using the production Durable Object context',async()=>{
  const s=fixture(),pending=[];let release,started;
  const sending=new Promise(resolve=>{started=resolve;}),held=new Promise(resolve=>{release=resolve;});
  s.env.EMAIL.send=async message=>{started();await held;s.mail.push(message);return {messageId:'accepted'};};
  const backend=new EpikApi({storage:{setAlarm:async()=>{}},waitUntil:work=>pending.push(work)},s.env);
  const response=await backend.fetch(new Request(origin+'/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({identifier:s.user.username,password}).toString()}));
  assert.equal(response.headers.get('Location'),'/');assert.equal(pending.length,1);await sending;assert.equal(s.mail.length,0);
  release();await Promise.all(pending);assert.equal(s.mail.length,1);
});
test('ban notices follow the committed ban and include reason, multiline notes, end date, IP restriction and appeal link',async()=>{
  const s=fixture();s.db.rows.users[0].networkKeys=['a'.repeat(64)];
  assert.equal((await s.ban()).status,200);assert.equal(s.mail.length,1);const message=s.mail[0];
  assert.match(message.subject,/ban notice/);assert.match(message.text,/Reason: Spam/);assert.match(message.text,/Moderator note: Please stop spamming.\nYou may appeal./);
  assert.match(message.text,/Ban ends: .*GMT/);assert.match(message.text,/IP restriction:/);assert.match(message.text,/\/appeals/);assert.match(message.html,/spamming.<br>You may appeal/);
  // Seeing the same active ban again must not generate a second ban letter.
  await s.login();assert.equal(s.mail.filter(m=>m.subject==='EpikBlox account ban notice').length,1);
});
test('denied and rolled-back bans never send notices; a queued mail failure cannot leave a partial ban',async()=>{
  const s=fixture();assert.equal((await s.ban(undefined,s.user)).status,404);assert.equal(s.mail.length,0);
  for(const name of ['moderation_log','accountMail']){
    s.db.failWrite=collection=>{if(collection===name)throw Error('fixture failure');};
    await assert.rejects(s.ban(),/fixture failure/);assert.equal(s.db.rows.users[0].moderation?.ban,undefined);assert.equal(s.db.rows.accountMail?.length||0,0);assert.equal(s.mail.length,0);
  }
});
test('unverified accounts get no notices, and changed/deleted email accounts cancel pending mail',async()=>{
  const s=fixture();s.user.emailVerifiedAt=null;
  assert.equal(await queueLoginEmail(s.db,s.env,s.user,'unverified'),false);assert.equal(s.db.rows.accountMail?.length||0,0);
  s.user.emailVerifiedAt=new Date();await queueLoginEmail(s.db,s.env,s.user,'old-address');s.db.rows.users[0].emailKey='replacement@example.com';
  await flushAccountEmails(s.env,s.useDatabase);assert.equal(s.mail.length,0);assert.equal(s.db.rows.accountMail[0].status,'cancelled');
  s.db.rows.users[0].emailKey=s.user.emailKey;await queueLoginEmail(s.db,s.env,s.user,'deleted');await s.db.collection('users').deleteOne({_id:s.user._id});
  await flushAccountEmails(s.env,s.useDatabase);assert.equal(s.mail.length,0);assert.equal(s.db.rows.accountMail[1].status,'cancelled');
});
test('provider failures retry later, concurrent drains claim once, and repeated events retain one body',async()=>{
  const s=fixture(),now=Date.now();let calls=0;
  s.env.EMAIL.send=async message=>{calls++;if(calls===1)throw Error('private provider details');s.mail.push(message);return {messageId:'accepted'};};
  await queueLoginEmail(s.db,s.env,s.user,'same-event');const content=JSON.stringify(s.db.rows.accountMail[0].content);
  await queueLoginEmail(s.db,s.env,{...s.user,username:'ChangedName'},'same-event');assert.equal(s.db.rows.accountMail.length,1);assert.equal(JSON.stringify(s.db.rows.accountMail[0].content),content);
  await flushAccountEmails(s.env,s.useDatabase,{now:now+100});assert.equal(calls,1);assert.equal(s.db.rows.accountMail[0].status,'pending');assert.equal(s.db.rows.accountMail[0].attempts,1);
  await flushAccountEmails(s.env,s.useDatabase,{now:now+1000});assert.equal(calls,1);
  await Promise.all([flushAccountEmails(s.env,s.useDatabase,{now:now+301000}),flushAccountEmails(s.env,s.useDatabase,{now:now+301000})]);assert.equal(calls,2);assert.equal(s.mail.length,1);
  await flushAccountEmails(s.env,s.useDatabase,{now:now+600000});assert.equal(calls,2);
});
test('retry dispatch is private and signed; cron delivers pending notices without exposing an endpoint',async()=>{
  const s=fixture();await queueLoginEmail(s.db,s.env,s.user,'retry');const backend=new EpikApi({storage:{setAlarm:async()=>{}}},s.env),path='/api/internal/account-mail';
  assert.equal((await worker.fetch(new Request(origin+path,{method:'POST',body:'{}'}),s.env)).status,404);
  assert.equal((await backend.fetch(new Request(origin+path,{method:'POST',body:'{}'}))).status,403);
  const headers=await signModerationRequest(secret,'{}','account-mail');assert.equal((await backend.fetch(new Request(origin+path,{method:'POST',headers,body:'{"tampered":true}'}))).status,403);
  const env={...s.env,API_BACKEND:{idFromName:name=>name,get:()=>({fetch:request=>backend.fetch(request)})}};
  await worker.scheduled({},env);assert.equal(s.mail.length,1);await worker.scheduled({},env);assert.equal(s.mail.length,1);
});
test('IP-only and permanent bans give accurate letters, and retry batches stay bounded',async()=>{
  const s=fixture(),ban={issuedAt:new Date(),expiresAt:null,reason:'Network spam',note:''};
  await queueBanEmail(s.db,s.env,s.user,ban,{ipOnly:true});for(let i=0;i<8;i++)await queueLoginEmail(s.db,s.env,s.user,'batch-'+i);
  await flushAccountEmails(s.env,s.useDatabase,{limit:100});assert.equal(s.mail.length,6);assert.match(s.mail[0].subject,/IP ban/);assert.match(s.mail[0].text,/Ban ends: Permanent/);assert.match(s.mail[0].text,/Moderator note: No additional note/);
});
test('a delivered notice with a failed acknowledgement retries with the identical Resend key and body',async t=>{
  const s=fixture();delete s.env.EMAIL;s.env.RESEND_API_KEY='server-only-fixture';let first=true;const requests=[];
  t.mock.method(globalThis,'fetch',async(url,options)=>{assert.equal(url,'https://api.resend.com/emails');requests.push({key:options.headers['Idempotency-Key'],body:options.body});return Response.json({id:'same-delivery'});});
  await queueLoginEmail(s.db,s.env,s.user,'ack-retry');
  s.db.failWrite=(name,update)=>{if(name==='accountMail'&&update.$set?.status==='sent'&&first){first=false;throw Error('Acknowledgement unavailable');}};
  await flushAccountEmails(s.env,s.useDatabase);assert.equal(s.db.rows.accountMail[0].status,'pending');
  await flushAccountEmails(s.env,s.useDatabase,{now:Date.now()+301000});assert.equal(requests.length,2);assert.deepEqual(requests[0],requests[1]);assert.equal(s.db.rows.accountMail[0].status,'sent');
});
test('email password reset changes the password, sends yellow and blue mail and accepts only the new password',async()=>{
  const s=fixture(),reset=(action,body)=>worker.fetch(new Request(origin+'/api/password-reset/'+action,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)}),s.env);
  assert.equal((await reset('request',{email:s.user.emailKey})).status,200);assert.equal(s.mail.length,1);
  assert.match(s.mail[0].html,/#ffd84d/);assert.match(s.mail[0].html,/#1767b6/);assert.ok(s.mail[0].html.includes(MAIL_LOGO));
  const token=s.mail[0].text.match(/#token=([A-Za-z0-9_-]{43})/)[1],newPassword='replacement-password-123';
  assert.equal((await reset('complete',{token,password:newPassword})).status,200);
  assert.equal((await s.login(password)).headers.get('Location'),'/login?error=invalid_login');assert.equal((await s.login(newPassword)).headers.get('Location'),'/');
  assert.equal((await reset('complete',{token,password:'another-password'})).status,400);
});
