import test from 'node:test';
import assert from 'node:assert/strict';
import {ObjectId} from 'mongodb';
import {createHash,pbkdf2Sync} from 'node:crypto';
import worker from '../src/worker.js';
import {handleAdmin,activeBan,permissionsFor,banPage,adminPage} from '../src/moderation.js';
import {signModerationRequest,verifyModerationRequest} from '../multiplayer-server/moderation-auth.js';
import {createModerationGate} from '../multiplayer-server/moderation-gate.js';
import {memoryDatabase} from './helpers/memory-database.js';
const origin='https://epikblox.test',secret='moderation-test-secret-at-least-32-characters';
const user=(id,name,moderation={})=>({_id:new ObjectId(id.toString(16).padStart(24,'0')),playerId:id,username:name,usernameKey:name.toLowerCase(),policyAcceptance:{version:'2026-10-12'},moderation});
function fixture(){const db=memoryDatabase({users:[user(4,'Bustus'),user(5,'Moderator'),user(6,'Player'),user(7,'Other')]});let actor=4;const notify=[];return {db,notify,set actor(value){actor=value;},async api(path,body,from=origin){const request=new Request(origin+'/api/admin/'+path,{method:body?'POST':'GET',headers:{Origin:from,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});const response=await handleAdmin(request,{MULTIPLAYER_SECRET:secret},async()=>db.rows.users.find(u=>u.playerId===actor),async(_,cb)=>cb(db),async(...args)=>notify.push(args));return {status:response.status,data:await response.json()};}};}
test('dashboard summaries and ban lists count active bans and preserve permission boundaries',async()=>{
 const f=fixture();
 await f.api('action',{action:'ban',playerId:6,reason:'Test',duration:0});
 await f.api('action',{action:'ban',playerId:7,reason:'Expired',duration:3600});f.db.rows.users.find(u=>u.playerId===7).moderation.ban.expiresAt=new Date(Date.now()-1000);
 const summary=await f.api('summary');assert.equal(summary.data.totalUsers,4);assert.equal(summary.data.activeBans,1);assert.equal(summary.data.actionsToday,2);
 const bans=await f.api('bans');assert.equal(bans.data.total,1);assert.deepEqual(bans.data.users.map(u=>u.playerId),[6]);
 assert.equal((await f.api('users?q=6')).data.user.ban.reason,'Test','moderators can still inspect a hidden account');
 await f.api('action',{action:'permissions',playerId:5,permissions:['kick']});f.actor=5;
 assert.equal((await f.api('summary')).data.actionsToday,null);assert.equal((await f.api('bans')).status,404);assert.equal((await f.api('staff')).status,404);
 f.actor=7;for(const endpoint of ['summary','bans','staff','history'])assert.equal((await f.api(endpoint)).status,404);
});
test('admin layout includes shared navigation, useful tools and strict access checks',async()=>{
 assert.equal(adminPage(user(6,'Player')).status,404);
 const page=adminPage(user(4,'Bustus')),html=await page.text();
 for(const item of ['shared-header','/site.css','/admin.css','bans-section','history-search','permission-options','Preview the ban letter'])assert(html.includes(item),item);
 assert.equal(page.headers.get('Cache-Control'),'no-store');assert.match(page.headers.get('Content-Security-Policy'),/script-src 'self'/);
});
test('only existing Bustus owns admin management; grants and every action are checked server-side',async()=>{
 const f=fixture();f.actor=6;assert.equal((await f.api('me')).status,404);f.actor=4;
 assert.equal((await f.api('action',{action:'permissions',playerId:5,permissions:['ban']})).status,200);
 f.actor=5;assert.equal((await f.api('me')).data.owner,false);
 assert.equal((await f.api('action',{action:'permissions',playerId:6,permissions:['ban']})).status,403);
 assert.equal((await f.api('action',{action:'unban',playerId:6})).status,403);
 assert.equal((await f.api('action',{action:'ban',playerId:4,reason:'x',duration:3600})).status,403);
 assert.equal((await f.api('action',{action:'ban',playerId:6,reason:'Spam',note:'Stop spamming',duration:3600})).status,200);
 assert(activeBan(f.db.rows.users.find(u=>u.playerId===6)));assert.equal(f.notify.length,1);
 assert.equal((await f.api('history')).status,404);
 f.actor=4;assert.equal((await f.api('staff')).data.staff.length,2);assert.equal((await f.api('history')).data.records.length,2);
 assert.equal((await f.api('action',{action:'permissions',playerId:5,permissions:[]})).status,200);f.actor=5;assert.equal((await f.api('me')).status,404);
 assert.deepEqual(permissionsFor(user(99,'Bustus')),[]);
});
test('cross-origin writes, bad permissions, oversized reasons, owner bans and self edits are rejected',async()=>{
 const f=fixture();
 for(const from of ['https://evil.test','null',''])assert.equal((await f.api('action',{action:'kick',playerId:6},from)).status,403);
 for(const body of [{action:'permissions',playerId:6,permissions:['owner']},{action:'ban',playerId:6,reason:'x'.repeat(161),duration:3600},{action:'ban',playerId:6,reason:'x',duration:-1}])assert.equal((await f.api('action',body)).status,400);
 assert.equal((await f.api('action',{action:'kick',playerId:4})).status,403);
 assert.equal((await f.api('action',{action:'permissions',playerId:4,permissions:[]})).status,403);
 assert.equal(f.db.rows.moderation_log?.length||0,0);
});
test('ban changes and audit log commit atomically; temporary bans expire and unban revokes old tickets',async()=>{
 const f=fixture();f.db.failWrite=name=>{if(name==='moderation_log')throw new Error('fixture failure');};
 await assert.rejects(()=>f.api('action',{action:'ban',playerId:6,reason:'Test',duration:0}),/fixture failure/);assert.equal(activeBan(f.db.rows.users[2]),null);f.db.failWrite=null;
 await f.api('action',{action:'ban',playerId:6,reason:'Test',duration:3600});const ban=activeBan(f.db.rows.users[2]);assert(ban);assert.equal(activeBan(f.db.rows.users[2],new Date(ban.expiresAt).getTime()),null);
 await f.api('action',{action:'unban',playerId:6});assert.equal(activeBan(f.db.rows.users[2]),null);assert.equal(f.db.rows.users[2].moderation.authVersion,2);
});
test('banned login shows letter, old sessions cannot play or mint tickets, logout stays available',async()=>{
 const f=fixture();await f.api('action',{action:'ban',playerId:6,reason:'<script>bad</script>',note:'Notice',duration:0});
 const token='a'.repeat(43),salt=Buffer.from('test-only-salt'),password='test-only-password';const player=f.db.rows.users[2];player.password={algorithm:'PBKDF2-HMAC-SHA256',iterations:100000,salt:salt.toString('base64'),hash:pbkdf2Sync(password,salt,100000,32,'sha256').toString('base64')};
 f.db.rows.sessions=[{userId:player._id,tokenHash:createHash('sha256').update(token).digest('base64url'),expiresAt:new Date(Date.now()+100000)}];
 const env={USE_DATABASE:cb=>cb(f.db),MULTIPLAYER_SECRET:secret,MULTIPLAYER_URL:'wss://game.test',ASSETS:{fetch:()=>new Response('PUBLIC')}};
 const request=(path,method='GET',body)=>worker.fetch(new Request(origin+path,{method,headers:{Origin:origin,Cookie:'__Host-epikblox_session='+token,...(body?{'Content-Type':'application/x-www-form-urlencoded'}:{})},...(body?{body}:{})}),env);
 for(const path of ['/api/me','/api/multiplayer-ticket','/api/avatar','/api/admin/me']){const response=await request(path,path==='/api/multiplayer-ticket'?'POST':'GET');assert.equal(response.status,403);assert.equal((await response.json()).banned,true);}
 for(const path of ['/play/test/','/play/doomspire/index.html','/admin','/admin/index.html'])assert.equal((await request(path)).headers.get('Location'),'/banned');
 const letter=await request('/banned');assert.equal(letter.status,403);const html=await letter.text();assert.match(html,/Logout/);assert.match(html,/&lt;script&gt;/);assert.doesNotMatch(html,/<script>|href="\/play/);
 const login=await request('/login','POST',new URLSearchParams({username:'Player',password}).toString());assert.equal(login.headers.get('Location'),'/banned');assert(login.headers.has('Set-Cookie'));
 const logout=await request('/logout','POST');assert.equal(logout.headers.get('Location'),'/login');assert.match(logout.headers.get('Set-Cookie'),/Max-Age=0/);

 const guest=await worker.fetch(new Request(origin+'/admin/index.html'),env);assert.equal(guest.status,404);
});
test('signed status requests reject tampering and stale signatures',async()=>{
 const body=JSON.stringify({ids:[]}),headers=new Headers(await signModerationRequest(secret,body,'status'));
 assert(await verifyModerationRequest(secret,body,headers,'status'));assert.equal(await verifyModerationRequest(secret,body+' ',headers,'status'),false);assert.equal(await verifyModerationRequest(secret,body,headers,'invalidate'),false);assert.equal(await verifyModerationRequest(secret,body,headers,'status',Date.now()+60000),false);
});
test('game gate rejects stale pre-ban tickets and removes connected banned players; failures close access',async()=>{
 const identity={id:'a',authVersion:0},players=new Map(),removed=[];let banned=false,version=0,clock=20000,fail=false;
 const gate=createModerationGate({origin,secret,players,now:()=>clock,onRemove:(p,reason)=>removed.push(reason),fetchStatus:async()=>{if(fail)throw new Error('offline');return Response.json({accounts:[{id:'a',banned,version}]});}});
 assert.equal(await gate.join(identity),null);players.set('a',{...identity,moderationChecked:clock});banned=true;assert.equal(await gate.join(identity),'banned');await gate.refresh();assert.deepEqual(removed,['banned']);banned=false;version=1;assert.equal(await gate.join(identity),'revoked');
 fail=true;clock+=13000;const previousRemovals=removed.length;await gate.refresh();assert.equal(removed.length,previousRemovals);clock+=60000;await assert.rejects(()=>gate.join(identity));await gate.refresh();assert.equal(removed.length,previousRemovals);assert.equal(players.get('a').accountPaused,true,'unverified players are paused until account checks recover');
});
