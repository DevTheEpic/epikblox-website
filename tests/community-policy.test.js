import test from 'node:test';
import assert from 'node:assert/strict';
import {ObjectId} from 'mongodb';
import {pbkdf2Sync} from 'node:crypto';
import worker from '../src/worker.js';
import {POLICY_VERSION,DISCORD_CALLBACK,communityRestriction} from '../src/community-policy.js';
import {tokenHash} from '../src/totp.js';
import {memoryDatabase} from './helpers/memory-database.js';
import {signModerationRequest} from '../multiplayer-server/moderation-auth.js';

const origin=new URL(DISCORD_CALLBACK).origin,password='fixture-password-only',secret='fixture-multiplayer-secret-32-characters';
const passwordRecord={algorithm:'PBKDF2-HMAC-SHA256',iterations:100000,salt:Buffer.from('fixture-salt').toString('base64'),hash:pbkdf2Sync(password,'fixture-salt',100000,32,'sha256').toString('base64')};
async function fixture({accepted=true,required=false,configured=true}={}){
  const users=['ExampleOne','ExampleTwo'].map((username,index)=>({_id:new ObjectId(),playerId:index+40,username,usernameKey:username.toLowerCase(),password:passwordRecord,data:{},...(accepted?{policyAcceptance:{version:POLICY_VERSION,acceptedAt:new Date()}}:{})}));
  const tokens=['a'.repeat(43),'b'.repeat(43)],sessions=await Promise.all(users.map(async(user,index)=>({_id:new ObjectId(),userId:user._id,tokenHash:await tokenHash(tokens[index]),expiresAt:new Date(Date.now()+600000)})));
  const db=memoryDatabase({users,sessions});
  const env={USE_DATABASE:fn=>fn(db),ASSETS:{fetch:async()=>new Response('public asset')},MULTIPLAYER_SECRET:secret,MULTIPLAYER_URL:'wss://test.invalid',DISCORD_REQUIRED:String(required),...(configured?{DISCORD_CLIENT_ID:'123456789012345678',DISCORD_CLIENT_SECRET:'fixture-discord-secret-only'}:{})};
  const api=(path,body,index=0,options={})=>worker.fetch(new Request(origin+path,{method:body!==undefined?'POST':'GET',headers:{Origin:origin,'Content-Type':'application/json',...(index!==null?{Cookie:'__Host-epikblox_session='+tokens[index]}:{}),...options.headers},...(body!==undefined?{body:JSON.stringify(body)}:{}),...options}),env);
  const start=async(index=0)=>{const response=await api('/api/account/discord/start',{password},index);assert.equal(response.status,200,await response.clone().text());return new URL((await response.json()).url).searchParams.get('state');};
  const callback=(state,index=0)=>api('/api/account/discord/callback?state='+state+'&code=fixture-code',undefined,index);
  return {users,tokens,db,env,api,start,callback};
}
function discord(t,id='123456789012345679'){
  const original=globalThis.fetch,calls=[];let userId=id;
  globalThis.fetch=async(url,options)=>{
    calls.push({url:String(url),options});
    if(String(url).endsWith('/oauth2/token'))return Response.json({access_token:'fixture-access-token',refresh_token:'fixture-refresh',scope:'identify'});
    if(String(url).endsWith('/users/@me'))return Response.json({id:userId,username:'DiscordExample',email:'must-not-be-saved@example.test',avatar:'not-retained'});
    if(String(url).endsWith('/oauth2/token/revoke'))return new Response(null,{status:200});
    if(String(url).endsWith('/internal/moderation'))return new Response(null,{status:204});
    throw Error('Unexpected outbound request '+url);
  };
  t.after(()=>{globalThis.fetch=original;});return {calls,set id(value){userId=value;}};
}
test('missing, stale, and current agreement versions are checked independently of Discord',()=>{
  assert.equal(communityRestriction({},{}).code,'POLICY_AGREEMENT_REQUIRED');
  assert.equal(communityRestriction({policyAcceptance:{version:'old'}},{}).code,'POLICY_AGREEMENT_REQUIRED');
  assert.equal(communityRestriction({policyAcceptance:{version:POLICY_VERSION}},{DISCORD_REQUIRED:'true'}).code,'DISCORD_REQUIRED');
  assert.equal(communityRestriction({policyAcceptance:{version:POLICY_VERSION}},{}),null);
  assert.equal(communityRestriction({policyAcceptance:{version:POLICY_VERSION},discord:{id:'id'}},{DISCORD_REQUIRED:'true'}),null);
});
test('agreement requires authentication, same origin, current version, and eligibility; receipt is durable and idempotent',async()=>{
  const f=await fixture({accepted:false}),body={version:POLICY_VERSION,agree:true,eligible:true};
  assert.equal((await f.api('/api/policy',body,null)).status,401);
  assert.equal((await f.api('/api/policy',body,0,{headers:{Origin:'https://evil.invalid',Cookie:'__Host-epikblox_session='+f.tokens[0],'Content-Type':'application/json'}})).status,403);
  for(const invalid of [{...body,version:'old'},{...body,agree:false},{...body,eligible:false}])assert.equal((await f.api('/api/policy',invalid)).status,409);
  assert.equal((await f.api('/api/policy',body)).status,200);
  const timestamp=f.db.rows.policyAcceptances[0].acceptedAt;
  assert.equal((await f.api('/api/policy',body)).status,200);
  assert.equal(f.db.rows.policyAcceptances.length,1);assert.deepEqual(f.db.rows.policyAcceptances[0].acceptedAt,timestamp);
  assert.equal((await (await f.api('/api/me')).json()).community.accepted,true);
});
test('Reject destroys only the current session without accepting; next login still needs agreement',async()=>{
  const f=await fixture({accepted:false});
  const response=await f.api('/api/policy/reject',{});
  assert.equal(response.status,303);assert.equal(response.headers.get('Location'),'/login');assert.match(response.headers.get('Set-Cookie'),/Max-Age=0/);
  assert.equal(f.db.rows.sessions.length,1);assert.equal(f.db.rows.users[0].policyAcceptance,undefined);
  const login=await worker.fetch(new Request(origin+'/login',{method:'POST',headers:{Origin:origin},body:new URLSearchParams({username:f.users[0].username,password})}),f.env);
  assert.equal(login.status,303);const cookie=login.headers.get('Set-Cookie').split(';')[0];
  const state=await worker.fetch(new Request(origin+'/api/policy',{headers:{Cookie:cookie}}),f.env);
  assert.equal((await state.json()).accepted,false);
});
test('games, Build and forum posting cannot bypass policy or Discord via direct or portable requests',async()=>{
  const f=await fixture({accepted:false,required:true});
  for(const path of ['/api/multiplayer-ticket','/api/forums']){
    const response=await f.api(path,{});assert.equal(response.status,403);assert.equal((await response.json()).code,'POLICY_AGREEMENT_REQUIRED');
  }
  assert.equal((await f.api('/play/test')).headers.get('Location'),'/account?restricted=POLICY_AGREEMENT_REQUIRED');
  f.db.rows.users[0].policyAcceptance={version:POLICY_VERSION};
  for(const path of ['/api/multiplayer-ticket','/api/forums'])assert.equal((await (await f.api(path,{})).json()).code,'DISCORD_REQUIRED');
  const portable=await worker.fetch(new Request(origin+'/api/portable',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+f.tokens[0]},body:JSON.stringify({path:'/api/multiplayer-ticket',method:'POST',body:'{}'})}),f.env);
  const result=await portable.json();assert.equal(result.status,403);assert.equal(JSON.parse(result.body).code,'DISCORD_REQUIRED');
  assert.equal((await f.api('/terms')).status,200);assert.equal((await f.api('/privacy')).status,200);assert.equal((await f.api('/account')).status,200);
  f.db.rows.users[0].playerId=4;f.db.rows.users[0].username='Bustus';
  assert.equal((await f.api('/build')).headers.get('Location'),'/account?restricted=DISCORD_REQUIRED');
});
test('unconfigured rollout does not suspend accepted accounts, while enabled requirement fails closed during an outage',async()=>{
  const f=await fixture({configured:false});
  let status=await (await f.api('/api/account/discord')).json();assert.equal(status.discordAvailable,false);assert.equal(status.suspended,false);
  assert.equal((await f.api('/api/account/discord/start',{password})).status,503);
  assert.equal((await f.api('/api/multiplayer-ticket',{})).status,200);
  f.env.DISCORD_REQUIRED='true';assert.equal((await f.api('/api/multiplayer-ticket',{})).status,403);
});
test('Discord authorization uses identify only, exact redirect, secret-free URL, bound state, and no saved tokens',async t=>{
  const mock=discord(t),f=await fixture();
  const state=await f.start();assert.equal(f.db.rows.discordLinkStates[0]._id,await tokenHash(state));
  assert.equal((await f.callback(state)).headers.get('Location'),'/account?discord=connected#discord-settings');
  assert.equal(f.db.rows.users[0].discord.id,'123456789012345679');assert.equal(f.db.rows.users[0].discord.username,'DiscordExample');
  assert.equal(f.db.rows.discordIdentities.length,1);assert.equal(f.db.rows.users[0].moderation.authVersion,1);
  const saved=JSON.stringify(f.db.rows);for(const secret of ['fixture-access-token','fixture-refresh','must-not-be-saved','not-retained'])assert(!saved.includes(secret));
  assert.equal(mock.calls.length,3);assert.equal(mock.calls[0].options.body.get('redirect_uri'),DISCORD_CALLBACK);assert(mock.calls[2].url.endsWith('/revoke'));
  const again=await f.callback(state);assert.match(again.headers.get('Location'),/expired/);assert.equal(mock.calls.length,3);
});
test('wrong user/session, expired state, cancellation, and cross-origin start are rejected before contacting Discord',async t=>{
  const mock=discord(t),f=await fixture();let state=await f.start();
  assert.match((await f.callback(state,1)).headers.get('Location'),/expired/);
  assert.equal(f.db.rows.discordLinkStates[0].used,false);
  f.db.rows.discordLinkStates[0].expiresAt=new Date(0);assert.match((await f.callback(state)).headers.get('Location'),/expired/);
  state=await f.start();assert.match((await f.api('/api/account/discord/callback?state='+state+'&error=access_denied')).headers.get('Location'),/cancelled/);
  assert.match((await f.callback(state)).headers.get('Location'),/expired/);
  assert.equal((await f.api('/api/account/discord/start',{password},0,{headers:{Origin:'https://evil.invalid','Content-Type':'application/json',Cookie:'__Host-epikblox_session='+f.tokens[0]}})).status,403);
  assert.equal(mock.calls.length,0);
});
test('same-session parallel callbacks can exchange a state only once',async t=>{
  const mock=discord(t),f=await fixture(),state=await f.start();
  const responses=await Promise.all([f.callback(state),f.callback(state)]);
  assert.equal(responses.filter(r=>r.headers.get('Location').includes('connected')).length,1);
  assert.equal(mock.calls.filter(call=>call.url.endsWith('/oauth2/token')).length,1);
});
test('an unlink during the provider response cannot be undone by the delayed callback',async t=>{
  discord(t);const f=await fixture(),state=await f.start(),provider=globalThis.fetch;let release,arrived;
  const waiting=new Promise(resolve=>{arrived=resolve;});
  globalThis.fetch=async(url,options)=>{
    if(String(url).endsWith('/users/@me')){arrived();await new Promise(resolve=>{release=resolve;});}
    return provider(url,options);
  };
  const pending=f.callback(state);await waiting;
  assert.equal((await f.api('/api/account/discord/unlink',{password})).status,200);release();
  assert.match((await pending).headers.get('Location'),/expired/);assert.equal(f.db.rows.users[0].discord,null);assert.equal(f.db.rows.discordIdentities?.length||0,0);
});
test('simultaneous accounts cannot claim the same Discord identity',async t=>{
  discord(t);const f=await fixture(),states=await Promise.all([f.start(),f.start(1)]);
  const responses=await Promise.all([f.callback(states[0]),f.callback(states[1],1)]);
  assert.equal(responses.filter(response=>response.headers.get('Location').includes('connected')).length,1);
  assert.equal(f.db.rows.discordIdentities.length,1);assert.equal(f.db.rows.users.filter(user=>user.discord?.id).length,1);
});
test('a failed account write rolls back the Discord reservation',async t=>{
  discord(t);const f=await fixture(),state=await f.start();
  f.db.failWrite=(name,write)=>{if(name==='users'&&write.$set?.discord)throw Error('Fixture write failed');};
  assert.match((await f.callback(state)).headers.get('Location'),/unavailable/);
  assert.equal(f.db.rows.discordIdentities?.length||0,0);assert.equal(f.db.rows.users[0].discord,undefined);
});
test('a new start, unlink or password reset invalidates old authorization attempts',async t=>{
  discord(t);const f=await fixture();
  let state=await f.start();await f.start();assert.match((await f.callback(state)).headers.get('Location'),/expired/);
  state=await f.start();assert.equal((await f.api('/api/account/discord/unlink',{password})).status,200);assert.match((await f.callback(state)).headers.get('Location'),/expired/);
  state=await f.start();f.db.rows.users[0].credentialVersion=1;assert.match((await f.callback(state)).headers.get('Location'),/expired/);
});
test('unlink clears the current profile, retains identity ownership, suspends access and permits another identity on the same account',async t=>{
  const mock=discord(t),f=await fixture({required:true});
  await f.callback(await f.start());assert.equal((await f.api('/api/multiplayer-ticket',{})).status,200);
  assert.equal((await f.api('/api/account/discord/unlink',{password})).status,200);assert.equal(f.db.rows.users[0].discord,null);assert.equal(f.db.rows.discordIdentities.length,1);
  assert.equal((await f.api('/api/multiplayer-ticket',{})).status,403);
  assert.match((await f.callback(await f.start(1),1)).headers.get('Location'),/in_use/);assert.equal(f.db.rows.users[1].discord,undefined);
  mock.id='123456789012345680';assert.match((await f.callback(await f.start())).headers.get('Location'),/connected/);
  assert.equal(f.db.rows.discordIdentities.length,2);assert.equal((await f.api('/api/multiplayer-ticket',{})).status,200);
});
test('reauthentication cannot be skipped and an enabled second factor is required for unlink',async()=>{
  const f=await fixture();assert.equal((await f.api('/api/account/discord/start',{password:'wrong'})).status,400);
  f.db.rows.users[0].twoFactor={enabled:true,version:'fixture',recoveryHashes:[]};
  assert.equal((await f.api('/api/account/discord/unlink',{password})).status,400);assert.equal(f.db.rows.users[0].discordRevision,undefined);
});
test('linking and unlinking cannot lift an account ban, including a ban imposed during OAuth',async t=>{
  discord(t);const f=await fixture(),state=await f.start();
  f.db.rows.users[0].moderation={ban:{reason:'Fixture ban',expiresAt:null}};
  assert.match((await f.callback(state)).headers.get('Location'),/banned/);assert.equal(f.db.rows.users[0].discord,undefined);
  assert.equal((await f.api('/api/account/discord/unlink',{password})).status,200);assert.equal(f.db.rows.users[0].moderation.ban.reason,'Fixture ban');
  assert.equal((await f.api('/api/account/discord/start',{password})).status,403);
});
test('live moderation checks reflect unlinked and unaccepted accounts for already-issued tickets',async()=>{
  const f=await fixture({required:true});const body=JSON.stringify({ids:f.users.map(u=>String(u._id))});
  f.db.rows.users[0].discord={id:'123456789012345679'};
  const response=await worker.fetch(new Request(origin+'/api/internal/moderation',{method:'POST',headers:await signModerationRequest(secret,body,'status'),body}),f.env);
  assert.deepEqual((await response.json()).accounts.map(a=>a.banned),[false,true]);
});
