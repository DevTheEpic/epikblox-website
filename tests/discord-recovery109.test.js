import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs/promises';
import {ObjectId} from 'mongodb';import {JSDOM} from 'jsdom';
import {memoryDatabase} from './helpers/memory-database.js';
import {DISCORD_RECOVERY_BOT,handleDiscordRecovery109,maskDiscordUsername} from '../src/discord-recovery109.js';
import {handleDiscordRecoveryAdmin109} from '../src/discord-recovery-admin109.js';
import {handlePasswordReset} from '../src/account-security.js';
import {encryptSecret,tokenHash,randomToken,decryptSecret} from '../src/totp.js';
import {addDiscordRecovery109} from '../src/discord-recovery-presentation109.js';
import {socialPresentation} from '../src/social-presentation.js';
import {adminPage} from '../src/moderation.js';
const origin='https://epik.test',env={MULTIPLAYER_SECRET:'fixture-security-secret-longer-than-thirty-two-characters'};
const BOT_TOKEN='fixture.bot-token-for-local-tests-only',discordId='123456789012345678',channelId='333333333333333333';
const user={_id:new ObjectId(),playerId:4,username:'Bustus',usernameKey:'bustus',discord:{id:discordId,username:'bustus_discord'},discordRevision:2,password:{hash:'existing-hash'},data:{bobux:42}};
const req=(path,body,headers={})=>new Request(origin+path,body===undefined?{}:{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
async function fixture({configured=true,extra={}}={}){
 const db=memoryDatabase({users:[user],sessions:[{_id:'s',userId:user._id}],siteSettings:configured?[{_id:DISCORD_RECOVERY_BOT,revision:1,enabled:true,bot:{id:'222222222222222222',username:'EpikBlox'},secret:await encryptSecret(env,DISCORD_RECOVERY_BOT,BOT_TOKEN)}]:[],...extra});
 const calls=[];const send=async(url,options)=>{
  const body=options.body?JSON.parse(options.body):null;calls.push({url,body});
  assert.equal(options.headers.Authorization,'Bot '+BOT_TOKEN);assert.equal(options.redirect,'manual');
  if(url.endsWith('/users/@me'))return Response.json({id:'222222222222222222',username:'EpikBlox',bot:true});
  if(url.endsWith('/users/@me/channels'))return Response.json({id:channelId,type:1});
  return Response.json({id:'444444444444444444',channel_id:channelId});
 };
 const run=(path,body,provider=send)=>handleDiscordRecovery109(req('/api/password-reset/discord/'+path,body),env,(_,cb)=>cb(db),provider);
 const select=async()=>{const r=await run('lookup',{username:'Bustus'});assert.equal(r.status,200);return r.json();};
 const complete=token=>handlePasswordReset(req('/api/password-reset/complete',{token,password:'new-test-password'}),env,(_,cb)=>cb(db),async()=>({hash:'new-password-hash'}));
 return {db,calls,send,run,select,complete};
}
test('mask shows only four Unicode characters and lookup never exposes recipient ID, password or reset token',async()=>{
 assert.equal(maskDiscordUsername('bustus_discord'),'bust**********');assert.equal(maskDiscordUsername('abc'),'abc');
 assert.equal(maskDiscordUsername('😀abcd'),'😀abc*');
 const f=await fixture(),selected=await f.select();assert.equal(selected.maskedUsername,'bust**********');
 assert.deepEqual(Object.keys(selected).sort(),['expiresIn','maskedUsername','ticket']);assert.match(selected.ticket,/^[A-Za-z0-9_-]{43}$/);
 assert.equal(f.db.rows.discordRecoveryLookups[0]._id,await tokenHash(selected.ticket));
 assert.ok(!JSON.stringify(f.db.rows).includes(selected.ticket));assert.equal(f.calls.length,0);
});
test('Discord recovery reuses the existing production login TTL index',async()=>{
 const f=await fixture();
 await f.db.collection('loginAttempts').createIndex({expiresAt:1},{expireAfterSeconds:0,name:'expire_login_attempts'});
 await assert.rejects(f.db.collection('loginAttempts').createIndex({expiresAt:1},{expireAfterSeconds:0,name:'expire_loginAttempts'}),{code:85});
 const selection=await f.select();
 assert.equal((await f.run('request',{ticket:selection.ticket})).status,200);
 assert.equal(f.calls.length,2);
 assert.equal(f.db.indexes.filter(index=>index.name==='loginAttempts').length,1);
});
test('DM recipient is server-bound, link is hashed/single-use, reset revokes sessions and preserves data and 2FA',async()=>{
 const f=await fixture();const factor={enabled:true,version:'factor-v1',recoveryHashes:['keep']};
 await f.db.collection('users').updateOne({_id:user._id},{$set:{twoFactor:factor}});
 const s=await f.select(),sent=await f.run('request',{ticket:s.ticket,recipient_id:'999999999999999999',password:'ignore'});
 assert.equal(sent.status,200);const reply=await sent.json();assert.equal(reply.sent,true);assert.ok(!JSON.stringify(reply).includes('#token='));
 assert.equal(f.calls[0].body.recipient_id,discordId);
 const body=f.calls[1].body,token=body.content.match(/#token=([A-Za-z0-9_-]{43})/)[1];
 assert.deepEqual(body.allowed_mentions,{parse:[]});assert.equal(body.flags,4);assert.equal(body.enforce_nonce,true);
 assert.equal(f.db.rows.passwordResets[0]._id,await tokenHash(token));assert.equal(f.db.rows.passwordResets[0].sent,true);
 assert.ok(!JSON.stringify(f.db.rows).includes(token));assert.ok(!body.content.includes('existing-hash'));
 const first=await f.complete(token);assert.equal(first.status,200);assert.deepEqual(await first.json(),{reset:true});
 assert.equal((await f.complete(token)).status,400);assert.equal(f.db.rows.sessions.length,0);assert.equal(f.db.rows.passwordResets.length,0);
 assert.deepEqual(f.db.rows.users[0].data,{bobux:42});assert.deepEqual(f.db.rows.users[0].twoFactor,factor);assert.equal(f.db.rows.users[0].credentialVersion,1);
 assert.equal(f.db.rows.users[0].password.hash,'new-password-hash');assert.equal(f.db.rows.users.length,1);
});
test('Discord unlink, relink, credential change and expiry invalidate selections and reset links',async()=>{
 for(const change of [{discord:null},{discordRevision:3},{credentialVersion:1}]){
  const f=await fixture(),s=await f.select();await f.db.collection('users').updateOne({_id:user._id},{$set:change});
  assert.equal((await f.run('request',{ticket:s.ticket})).status,400);assert.equal(f.calls.length,0);
 }
 for(const change of [{discord:null},{discordRevision:3},{credentialVersion:1}]){
  const f=await fixture(),s=await f.select();await f.run('request',{ticket:s.ticket});const token=f.calls[1].body.content.match(/#token=([A-Za-z0-9_-]{43})/)[1];
  await f.db.collection('users').updateOne({_id:user._id},{$set:change});assert.equal((await f.complete(token)).status,400);assert.equal(f.db.rows.users[0].password.hash,'existing-hash');
 }
 const f=await fixture(),s=await f.select();await f.db.collection('discordRecoveryLookups').updateOne({_id:await tokenHash(s.ticket)},{$set:{expiresAt:new Date(0)}});
 assert.equal((await f.run('request',{ticket:s.ticket})).status,400);
 for(const change of [{expiresAt:new Date(0)},{sent:false}]){
  const pending=await fixture(),selected=await pending.select();await pending.run('request',{ticket:selected.ticket});
  const token=pending.calls[1].body.content.match(/#token=([A-Za-z0-9_-]{43})/)[1];
  await pending.db.collection('passwordResets').updateOne({_id:await tokenHash(token)},{$set:change});
  assert.equal((await pending.complete(token)).status,400);assert.equal(pending.db.rows.users[0].password.hash,'existing-hash');
 }
});
test('parallel send and completion requests produce only one DM and one successful reset',async()=>{
 const f=await fixture(),s=await f.select();const sends=await Promise.all([f.run('request',{ticket:s.ticket}),f.run('request',{ticket:s.ticket})]);
 assert.equal(sends.filter(r=>r.status===200).length,1);assert.equal(f.calls.length,2);
 const token=f.calls[1].body.content.match(/#token=([A-Za-z0-9_-]{43})/)[1];
 const resets=await Promise.all([f.complete(token),f.complete(token)]);assert.equal(resets.filter(r=>r.status===200).length,1);
 assert.equal(f.db.rows.users[0].credentialVersion,1);
});
test('a new lookup cannot bypass the per-account send cooldown',async()=>{
 const f=await fixture(),a=await f.select();await f.run('request',{ticket:a.ticket});const b=await f.select();
 const denied=await f.run('request',{ticket:b.ticket});assert.equal(denied.status,429);assert.equal(f.calls.length,2);
});
test('blocked DMs, provider limits and missing credentials never produce a usable reset or false success',async()=>{
 for(const status of [403,401,429,500]){
  const f=await fixture(),s=await f.select();const response=await f.run('request',{ticket:s.ticket},async()=>Response.json({retry_after:90,error:'provider-private-body'},{status}));
  assert.ok([429,502,503].includes(response.status));const body=await response.json();assert.equal(body.sent,undefined);assert.ok(!JSON.stringify(body).includes('provider-private-body'));
  assert.equal(f.db.rows.passwordResets.length,0);
  if(status===429){assert.ok(f.db.rows.siteSettings[0].retryAt>Date.now());assert.equal((await f.run('lookup',{username:'Bustus'})).status,429);}
 }
 const f=await fixture({configured:false});assert.deepEqual(await(await f.run('status')).json(),{available:false});assert.equal((await f.run('lookup',{username:'Bustus'})).status,503);assert.equal(f.calls.length,0);
});
test('cross-origin, oversized and malformed recovery input is rejected without contacting Discord',async()=>{
 const f=await fixture();const call=r=>handleDiscordRecovery109(r,env,(_,cb)=>cb(f.db),f.send);
 assert.equal((await call(req('/api/password-reset/discord/lookup',{username:'Bustus'},{Origin:'https://evil.test'}))).status,403);
 assert.equal((await call(req('/api/password-reset/discord/lookup',{username:'x'.repeat(2000)}))).status,400);
 assert.equal((await f.run('request',{ticket:'bad'})).status,400);assert.equal(f.calls.length,0);
});
test('verified-email reset remains usable and cannot be forged as a Discord reset',async()=>{
 const token=randomToken(),f=await fixture({extra:{users:[{...user,emailKey:'fixture@example.test',emailVerifiedAt:new Date()}],passwordResets:[{_id:await tokenHash(token),userId:user._id,emailKey:'fixture@example.test',sent:true,expiresAt:new Date(Date.now()+60000)}]}});
 assert.equal((await f.complete(token)).status,200);
 const bad=randomToken();await f.db.collection('passwordResets').insertOne({_id:await tokenHash(bad),userId:user._id,emailKey:'other@example.test',sent:true,expiresAt:new Date(Date.now()+60000)});
 assert.equal((await f.complete(bad)).status,400);
});
test('bot setup requires owner/password/origin, validates a bot, encrypts its token and audits changes',async()=>{
 const f=await fixture({configured:false});const call=(body,actor=user,verify=async p=>p==='owner-password')=>handleDiscordRecoveryAdmin109(req('/api/admin/discord-recovery',body),env,async()=>actor,(_,cb)=>cb(f.db),verify,f.send);
 assert.equal((await call(undefined,null)).status,404);assert.equal((await call(undefined,{...user,playerId:8,username:'Mod',moderation:{permissions:['ban']}})).status,404);
 const body={action:'save',revision:0,token:BOT_TOKEN,password:'owner-password'};
 assert.equal((await call({...body,password:'wrong'})).status,400);assert.equal(f.calls.length,0);
 const saved=await call(body);assert.equal(saved.status,200);const result=await saved.json();assert.equal(result.configured,true);assert.ok(!JSON.stringify(result).includes(BOT_TOKEN));
 const config=f.db.rows.siteSettings[0];assert.equal(await decryptSecret(env,DISCORD_RECOVERY_BOT,config.secret),BOT_TOKEN);assert.ok(!JSON.stringify(f.db.rows).includes(BOT_TOKEN));assert.equal(f.db.rows.moderation_log.length,1);
 assert.equal((await call(body)).status,409);assert.equal((await call({action:'disable',revision:1,password:'owner-password'})).status,200);assert.equal(f.db.rows.siteSettings[0].secret,null);
});
test('bot setup enforces existing 2FA and rolls back on audit failure',async()=>{
 const f=await fixture({configured:false});const code='a'.repeat(32);await f.db.collection('users').updateOne({_id:user._id},{$set:{twoFactor:{enabled:true,version:'v1',recoveryHashes:[await tokenHash(code)]}}});
 const call=body=>handleDiscordRecoveryAdmin109(req('/api/admin/discord-recovery',body),env,async()=>user,(_,cb)=>cb(f.db),async()=>true,f.send);
 const body={action:'save',revision:0,token:BOT_TOKEN,password:'owner-password'};assert.equal((await call(body)).status,400);
 assert.equal((await call({...body,revision:2,code})).status,409);assert.equal(f.db.rows.users[0].twoFactor.recoveryHashes.length,1);
 f.db.failWrite=name=>{if(name==='moderation_log')throw Error('fixture audit failure');};await assert.rejects(call({...body,code}));
 assert.equal(f.db.rows.siteSettings[0].enabled,false);assert.equal(f.db.rows.users[0].twoFactor.recoveryHashes.length,1);
 f.db.failWrite=null;assert.equal((await call({...body,code})).status,200);assert.equal(f.db.rows.users[0].twoFactor.recoveryHashes.length,0);
});
test('recovery is added once alongside email, scopes form buttons, and never promises current passwords',async()=>{
 const base='<html><head><link data-epik-social-assets rel="stylesheet" href="/social.css"></head><body><form id="reset-request"></form><form id="reset-complete" hidden></form><script src="/new/client/password-reset.js?v=1"></script></body></html>';
 const html=addDiscordRecovery109(base,'/new/forgot/');assert.equal(addDiscordRecovery109(html,'/new/forgot/'),html);
 const doc=new JSDOM(html).window.document;assert.equal(doc.querySelectorAll('#discord-recovery109').length,1);assert.ok(doc.querySelector('#reset-request'));assert.ok(doc.querySelector('#reset-complete'));assert.match(html,/password-reset.js\?v=109/);
 const response=await socialPresentation(new Request(origin+'/new/forgot/'),new Response(base,{headers:{'Content-Type':'text/html','Content-Length':'123'}}));assert.equal(response.headers.get('Referrer-Policy'),'no-referrer');assert.equal(response.headers.get('Content-Length'),null);
 assert.match(await adminPage(user).text(),/discord-recovery-admin109/);
 for(const path of ['password-reset.js','new/client/password-reset.js']){const s=await fs.readFile(new URL('../dist/'+path,import.meta.url),'utf8');assert.doesNotMatch(s,/querySelectorAll\(['"]form button/);assert.match(s,/#reset-request button,#reset-complete button/);}
});
