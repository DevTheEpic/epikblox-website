import test from 'node:test';
import assert from 'node:assert/strict';
import {ObjectId} from 'mongodb';
import worker from '../src/worker.js';
import {activeBan,handleAdmin,handleModerationStatus} from '../src/moderation.js';
import {networkKey,findNetworkBan,setNetworkBan} from '../src/network-bans.js';
import {applyAccountNetwork} from '../src/account-access.js';
import {signModerationRequest} from '../multiplayer-server/moderation-auth.js';
import {memoryDatabase} from './helpers/memory-database.js';

const origin='https://epik.test',secret='network-test-secret-'.repeat(3),env={MULTIPLAYER_SECRET:secret};
const account=(name,id)=>({_id:new ObjectId(),username:name,usernameKey:name.toLowerCase(),playerId:id,data:{}});
const owner=account('Bustus',4),target=account('rexcker',489),alt=account('OrdinaryPlayer',490);
function request(path='/api/me',ip='203.0.113.45',options={}){
 const r=new Request(origin+path,{...options,headers:{Origin:origin,'CF-Connecting-IP':ip,...options.headers}});
 Object.defineProperty(r,'cf',{value:{colo:'TEST'}});return r;
}
const use=db=>(_,fn)=>fn(db);
const action=(db,playerId,op,duration=0)=>handleAdmin(request('/api/admin/action','203.0.113.100',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({playerId,action:op,duration,reason:'Test moderation'})}),env,async()=>owner,use(db),async()=>true);

test('addresses are keyed privately and only platform-trusted headers count',async()=>{
 const first=await networkKey(request(),env);assert.match(first,/^[a-f0-9]{64}$/);
 assert.equal(first,await networkKey(request(),env));assert.notEqual(first,await networkKey(request('/','203.0.113.46'),env));
 assert.equal(await networkKey(new Request(origin,{headers:{'CF-Connecting-IP':'203.0.113.45','X-Forwarded-For':'203.0.113.45'}}),env),null);
 assert.equal(await networkKey(request('/','203.0.113.45',{headers:{'CF-Worker':'proxy.example'}}),env),null);
 assert.equal(first,await networkKey(request('/','203.0.113.45',{headers:{'CF-Connecting-IPv6':'2001:db8::999'}}),env));
 assert.equal(await networkKey(request('/','2001:0db8:0:0:0:0:0:1'),env),await networkKey(request('/','2001:db8::1'),env));
 assert.equal(await networkKey(request('/','240.1.2.3',{headers:{'CF-Connecting-IPv6':'2001:db8::1'}}),env),await networkKey(request('/','2001:db8::1'),env));
 for(const ip of ['invalid','300.2.3.4','1.2.3.4, 5.6.7.8','2a06:98c0::103','2a06:98c0:3600::103'])assert.equal(await networkKey(request('/',ip),env),null);
});

test('banning rexcker works and blocks alternate accounts on the recorded network; unban and expiration release it',async()=>{
 const db=memoryDatabase({users:[owner,target,alt]});
 const tracked=await applyAccountNetwork(request(),env,db,target);assert.equal(tracked.networkKeys.length,1);
 assert.equal((await action(db,target.playerId,'ban')).status,200);
 const locked=await applyAccountNetwork(request(),env,db,alt);assert.ok(activeBan(locked));
 assert.equal(db.rows.networkBans.length,1);assert.equal(db.rows.networkBans[0].key,tracked.networkKeys[0]);
 assert.equal(JSON.stringify(db.rows).includes('203.0.113.45'),false);
 const allowedOwner=await applyAccountNetwork(request(),env,db,owner);assert.equal(activeBan(allowedOwner),null);
 assert.equal((await action(db,4,'ban')).status,403);
 assert.equal((await action(db,target.playerId,'unban')).status,200);assert.equal(db.rows.networkBans.length,0);
 assert.equal(activeBan(await applyAccountNetwork(request(),env,db,await db.collection('users').findOne({_id:alt._id}))),null);
 await setNetworkBan(db,tracked,{reason:'Expired',issuedAt:new Date(0),expiresAt:new Date(1)});
 assert.equal(await findNetworkBan(db,tracked.networkKeys),null);
});

test('unbanning one account does not clear another account ban on the same network',async()=>{
 const key=await networkKey(request(),env),db=memoryDatabase({users:[owner,{...target,networkKeys:[key]},{...alt,networkKeys:[key]}]});
 await action(db,target.playerId,'ban');await action(db,alt.playerId,'ban');await action(db,target.playerId,'unban');
 assert.ok(await findNetworkBan(db,[key]));assert.equal(db.rows.networkBans.length,1);assert.equal(db.rows.networkBans[0].sourceId,String(alt._id));
});

test('bot policy applies to existing accounts and cannot be undone with ordinary Unban',async()=>{
 const bot=account('crash_BOT_11',491),db=memoryDatabase({users:[owner,bot]});
 assert.equal(activeBan(bot).policy,'bot-name');
 assert.equal((await action(db,491,'unban')).status,409);
 const result=await applyAccountNetwork(request(),env,db,bot);assert.equal(activeBan(result).policy,'bot-name');assert.equal(db.rows.networkBans.length,1);
});

test('moderation status checks bot policy, removed immunity, network bans and expired bans without exposing keys',async()=>{
 const key=await networkKey(request(),env),bot=account('robot',492),db=memoryDatabase({users:[{...target,moderation:{ban:{reason:'Banned'}}},{...alt,networkKeys:[key]},bot]});
 await setNetworkBan(db,{...target,networkKeys:[key]},{reason:'Network',issuedAt:new Date(),expiresAt:null});
 const ids=[target,alt,bot].map(u=>String(u._id)),body=JSON.stringify({ids}),headers=await signModerationRequest(secret,body,'status');
 const response=await handleModerationStatus(new Request(origin+'/api/internal/moderation',{method:'POST',headers,body}),env,use(db));
 assert.equal(response.status,200);const data=await response.json();assert.equal(data.accounts.filter(a=>a.banned).length,3);assert.equal(JSON.stringify(data).includes(key),false);
});

async function signedInEnvironment(db,user,token='s'.repeat(43)){
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
 const tokenHash=Buffer.from(digest).toString('base64url');
 await db.collection('sessions').insertOne({tokenHash,userId:user._id,expiresAt:new Date(Date.now()+60000)});
 return {env:{...env,USE_DATABASE:fn=>fn(db),ASSETS:{fetch:()=>new Response('asset')}},token};
}
test('real Worker gates authenticated APIs, keeps addresses private and retains the original network through portable requests',async()=>{
 const db=memoryDatabase({users:[target,alt]}),session=await signedInEnvironment(db,alt);
 const req=request('/api/me','203.0.113.45',{headers:{Cookie:'__Host-epikblox_session='+session.token}});
 const visible=await worker.fetch(req,session.env);assert.equal(visible.status,200);const text=await visible.text();assert.equal(JSON.parse(text).loggedIn,true);assert.equal(text.includes('networkKeys'),false);assert.equal(text.includes('203.0.113.45'),false);
 const key=await networkKey(request(),env);await setNetworkBan(db,{...target,networkKeys:[key]},{reason:'Test',issuedAt:new Date(),expiresAt:null});
 const blocked=await worker.fetch(request('/api/me','203.0.113.45',{headers:{Cookie:'__Host-epikblox_session='+session.token}}),session.env);assert.equal(blocked.status,403);
 // An account without any previous network history must still be blocked through /api/portable.
 const fresh=account('FreshPlayer',501);await db.collection('users').insertOne(fresh);const portableSession=await signedInEnvironment(db,fresh,'p'.repeat(43));
 const portable=await worker.fetch(request('/api/portable','203.0.113.45',{method:'POST',headers:{Authorization:'Bearer '+portableSession.token,'Content-Type':'application/json'},body:JSON.stringify({path:'/api/me'})}),portableSession.env);
 assert.equal((await portable.json()).status,403);assert.equal(db.rows.users.find(u=>u.playerId===501).networkKeys[0],key);
});

test('a failed network-ban write rolls back the account ban and moderation log',async()=>{
 const key=await networkKey(request(),env),db=memoryDatabase({users:[owner,{...target,networkKeys:[key]}]});
 db.failWrite=(name)=>{if(name==='networkBans')throw Error('Simulated write failure');};
 await assert.rejects(action(db,target.playerId,'ban'),/Simulated/);
 assert.equal(db.rows.users.find(u=>u.playerId===489).moderation,undefined);assert.equal(db.rows.moderation_log,undefined);
});

test('signup from a banned address is rejected before creating an account',async()=>{
 const key=await networkKey(request(),env),db=memoryDatabase({users:[target]});
 await setNetworkBan(db,{...target,networkKeys:[key]},{reason:'Test',issuedAt:new Date(),expiresAt:null});
 const response=await worker.fetch(request('/signup','203.0.113.45',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'characterName=FreshPlayer&password=test-password'}),{...env,USE_DATABASE:fn=>fn(db)});
 assert.equal(response.status,403);assert.equal((await response.json()).code,'NETWORK_BANNED');assert.equal(db.rows.users.length,1);
});

test('login records networks only after verifying the password and redirects network-banned accounts',async()=>{
 const salt=new Uint8Array(16),password='test-password',iterations=100000;
 const cryptoKey=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
 const hash=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations},cryptoKey,256);
 const user={...alt,password:{algorithm:'PBKDF2-HMAC-SHA256',iterations,salt:Buffer.from(salt).toString('base64'),hash:Buffer.from(hash).toString('base64')}};
 const db=memoryDatabase({users:[user]}),context={...env,USE_DATABASE:fn=>fn(db)};
 const login=pass=>worker.fetch(request('/login','203.0.113.45',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({characterName:alt.username,password:pass}).toString()}),context);
 assert.equal((await login('wrong')).headers.get('Location'),'/login?error=invalid_login');assert.equal(db.rows.users[0].networkKeys,undefined);
 const key=await networkKey(request(),env);await setNetworkBan(db,{...target,networkKeys:[key]},{reason:'Test',issuedAt:new Date(),expiresAt:null});
 const response=await login(password);assert.equal(response.headers.get('Location'),'/banned');assert.match(response.headers.get('Set-Cookie'),/__Host-epikblox_session=/);assert.deepEqual(db.rows.users[0].networkKeys,[key]);
});
