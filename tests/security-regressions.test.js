import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createHash,pbkdf2Sync} from 'node:crypto';
import {ObjectId} from 'mongodb';
import {handleBuild} from '../src/build.js';
import {newBuildWorld} from '../src/build-model.js';
import {createBuildRoomSync} from '../multiplayer-server/build-rooms.js';
import {createConnectionAdmission} from '../multiplayer-server/connection-admission.js';
import {consumeLoginAttempt} from '../src/login-throttle.js';
import {validAlphaKey} from '../src/alpha-key.js';
import {TRUSTED_NETWORK_KEY} from '../src/network-bans.js';
import {memoryDatabase} from './helpers/memory-database.js';
import worker from '../src/worker.js';
import {bindGameLifecycle} from '../epikblox-blank/public/game-lifecycle.js';

const origin='https://epik.test',secret='test-secret-at-least-32-characters-long';
const owner={_id:new ObjectId(),playerId:4,username:'Bustus'},editor={_id:new ObjectId(),playerId:50,username:'Example'};
function setup(){
 const id=crypto.randomUUID(),world=newBuildWorld(),game={_id:'game',id,owner:4,creator:'Bustus',name:'Together',collaborators:[],world,revision:1};
 const db=memoryDatabase({users:[owner,{...editor,usernameKey:'example'}],privateBuildGames:[game],publishedGames:[{_id:id,id,owner:4}]});
 const run=(user,path,body)=>handleBuild(new Request(origin+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)}),{MULTIPLAYER_SECRET:secret},async()=>user,(_,cb)=>cb(db));
 return {id,world,db,run};
}
test('removal invalidates both pending invitations and edit requests; a new owner invite can grant access',async()=>{
 const s=setup();await s.run(owner,'/api/build/invite',{gameId:s.id,username:'Example'});await s.run(editor,'/api/build/request',{gameId:s.id});
 const invite=s.db.rows.buildInvitations.find(r=>r.kind==='invite'),request=s.db.rows.buildInvitations.find(r=>r.kind==='request');
 const respond=(user,id)=>s.run(user,'/api/build/invitations/'+encodeURIComponent(id)+'/respond',{accept:true});
 assert.equal((await respond(owner,request._id)).status,200);assert.deepEqual(s.db.rows.privateBuildGames[0].collaborators,[50]);
 assert.equal((await s.run(owner,'/api/build/games/'+s.id+'/remove-editor',{playerId:50})).status,200);
 assert.equal((await respond(editor,invite._id)).status,404);assert.deepEqual(s.db.rows.privateBuildGames[0].collaborators,[]);
 await s.run(owner,'/api/build/invite',{gameId:s.id,username:'Example'});assert.equal((await respond(editor,invite._id)).status,200);assert.deepEqual(s.db.rows.privateBuildGames[0].collaborators,[50]);
});
test('an invite issued from a read preceding removal cannot regain access, including legacy invitations',async()=>{
 for(const kind of ['invite','request'])for(const generation of [undefined,0]){
  const s=setup();await s.run(owner,'/api/build/games/'+s.id+'/remove-editor',{playerId:50});
  await s.db.collection('buildInvitations').insertOne({_id:'stale',kind,gameId:s.id,owner:4,sender:kind==='invite'?4:50,recipient:kind==='invite'?50:4,status:'pending',...(generation===undefined?{}:{editorVersion:generation})});
  assert.equal((await s.run(kind==='invite'?editor:owner,'/api/build/invitations/stale/respond',{accept:true})).status,404);
  assert.deepEqual(s.db.rows.privateBuildGames[0].collaborators,[]);
 }
});
function roomSync(){
 const id=crypto.randomUUID(),world=newBuildWorld(),room={id:'build:'+id,build:true,buildRevision:7,buildWorld:world,players:new Map(),broadcast(){}},rooms=new Map([[room.id,room]]),calls=[],removed=[],replaced=[];
 const sync=createBuildRoomSync({origin,secret,rooms,createRoom:()=>assert.fail('existing room'),replaceRoom:(r,s)=>{replaced.push(s.revision);r.buildRevision=s.revision;r.buildWorld=s.world;},removePlayer:p=>{removed.push(p);room.players.delete(p.id);},fetchStatus:async(_,options)=>new Promise(resolve=>calls.push({data:JSON.parse(options.body).games[0],finish:state=>resolve(Response.json({games:[{id,...state}]}))}))});
 return {id,room,sync,calls,removed,replaced,world};
}
const untilCall=async(s,count)=>{for(let i=0;i<30&&s.calls.length<count;i++)await new Promise(resolve=>setTimeout(resolve,0));assert.equal(s.calls.length,count);};
test('a delayed Build refresh cannot kick a newly joined authorized editor or roll back newer physics',async()=>{
 const s=roomSync(),a={id:'owner',playerId:4,socket:{}};s.room.players.set(a.id,a);
 const refresh=s.sync.refresh();await untilCall(s,1);assert.deepEqual(s.calls[0].data.players,[4]);
 const join=s.sync.join({gameId:s.room.id,playerId:50});await untilCall(s,2);s.calls[1].finish({revision:9,world:s.world,allowed:[50]});assert.equal(await join,s.room);
 const b={id:'editor',playerId:50,socket:{}};s.room.players.set(b.id,b);
 s.calls[0].finish({revision:8,world:s.world,allowed:[4]});await refresh;
 assert.deepEqual(s.removed,[]);assert.equal(s.room.buildRevision,9);assert.deepEqual(s.replaced,[9]);
 const staleJoin=s.sync.join({gameId:s.room.id,playerId:4});await untilCall(s,3);s.calls[2].finish({revision:7,world:s.world,allowed:[4]});await staleJoin;
 assert.equal(s.room.buildRevision,9);assert.deepEqual(s.replaced,[9]);
});
test('an old authorization response cannot kick a reconnected session, while the next denied check still removes it',async()=>{
 const s=roomSync(),p={id:'editor',playerId:50,socket:{}};s.room.players.set(p.id,p);
 const old=s.sync.refresh();await untilCall(s,1);p.socket={};s.calls[0].finish({revision:7,allowed:[]});await old;assert.deepEqual(s.removed,[]);
 const current=s.sync.refresh();await untilCall(s,2);s.calls[1].finish({revision:7,allowed:[]});await current;assert.deepEqual(s.removed,[p]);
});
test('64 idle connections consume no player slots; concurrent authenticated joins reserve capacity and reconnects remain possible',()=>{
 const players=new Map(),gate=createConnectionAdmission({players});
 for(let i=0;i<64;i++)assert.equal(gate.track(new EventEmitter(),'source-'+i),true);
 assert.equal(gate.pending,64);assert.equal(gate.reserved,0);assert.equal(gate.capacity('legit'),true);
 const sockets=[];for(let i=0;i<64;i++){const socket=new EventEmitter();sockets.push(socket);assert.equal(gate.reserve(socket,'player-'+i),true);}
 assert.equal(gate.capacity('extra'),false);assert.equal(gate.reserve(new EventEmitter(),'extra'),false);
 gate.release(sockets[0]);players.set('player-0',{});assert.equal(gate.capacity('player-0'),true);assert.equal(gate.reserve(new EventEmitter(),'player-0'),true);
 gate.release(sockets[1]);assert.equal(gate.reserve(new EventEmitter(),'extra'),true);
});
test('idle handshake limits cannot block a signed-ticket handshake and pending sockets are released on close',()=>{
 const gate=createConnectionAdmission({players:new Map(),pendingLimit:8,pendingPerSource:2});
 const a=new EventEmitter(),b=new EventEmitter();assert.ok(gate.track(a,'same'));assert.ok(gate.track(b,'same'));assert.equal(gate.canAccept('same'),false);assert.equal(gate.canAccept('same','verified-user'),true);
 a.emit('close');assert.equal(gate.canAccept('same'),true);
});
test('login attempts persist across requests, case changes and parallel calls, then recover after the window',async()=>{
 const db=memoryDatabase(),request=new Request(origin+'/login'),env={[TRUSTED_NETWORK_KEY]:'a'.repeat(64)},now=1230000;
 const first=await Promise.all(Array.from({length:10},(_,i)=>consumeLoginAttempt(db,request,env,i%2?'ExAmPlE':'example',now)));
 assert.equal(first.filter(x=>x.allowed).length,10);assert.equal((await consumeLoginAttempt(db,request,env,'example',now)).allowed,false);
 assert.ok((await consumeLoginAttempt(db,request,env,'example',now+300000)).allowed);
 assert.ok(db.rows.loginAttempts.every(row=>!JSON.stringify(row).includes('example')));
});
test('network throttling survives username changes and global account throttling survives network changes',async()=>{
 const db=memoryDatabase(),request=new Request(origin+'/login'),env={[TRUSTED_NETWORK_KEY]:'b'.repeat(64)},now=1000;
 for(let i=0;i<60;i++)assert.ok((await consumeLoginAttempt(db,request,env,'name'+i,now)).allowed);
 assert.equal((await consumeLoginAttempt(db,request,env,'another',now)).allowed,false);
 const accounts=memoryDatabase();for(let i=0;i<30;i++)assert.ok((await consumeLoginAttempt(accounts,request,{[TRUSTED_NETWORK_KEY]:String(i).padStart(64,'0')},'Example',now)).allowed);
 assert.equal((await consumeLoginAttempt(accounts,request,{[TRUSTED_NETWORK_KEY]:'f'.repeat(64)},'Example',now)).allowed,false);
});
test('real login and portable login return 429 before checking a password when throttled, and valid login works',async t=>{
 const now=Math.floor(Date.now()/300000)*300000+60000;t.mock.method(Date,'now',()=>now);
 const password='fixture-password-123',salt=Buffer.alloc(16,1),hash=pbkdf2Sync(password,salt,100000,32,'sha256');
 const db=memoryDatabase({users:[{...editor,usernameKey:'example',password:{algorithm:'PBKDF2-HMAC-SHA256',iterations:100000,salt:salt.toString('base64'),hash:hash.toString('base64')}}]}),env={USE_DATABASE:cb=>cb(db),MULTIPLAYER_SECRET:secret,[TRUSTED_NETWORK_KEY]:'c'.repeat(64)};
 const form=p=>new URLSearchParams({username:'Example',password:p}).toString();
 const login=p=>worker.fetch(new Request(origin+'/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:form(p)}),env);
 assert.equal((await login(password)).headers.get('Location'),'/');
 for(let i=0;i<9;i++)assert.equal((await login('wrong-password')).status,303);
 const limited=await login(password);assert.equal(limited.status,429);assert.ok(Number(limited.headers.get('Retry-After'))>0);assert.equal(limited.headers.get('Set-Cookie'),null);
 const portable=await worker.fetch(new Request(origin+'/api/portable',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:'/login',method:'POST',contentType:'application/x-www-form-urlencoded',body:form(password)})}),env);
 const data=await portable.json();assert.equal(data.status,429);assert.ok(Number(data.headers['Retry-After'])>0);
});
test('alpha validation requires the exact Cloudflare Account_Key secret and rejects missing or malformed credentials',async()=>{
 const key='isolated-fixture-alpha-key',env={Account_Key:key};
 assert.equal(await validAlphaKey(key,env),true);assert.equal(await validAlphaKey('wrong',env),false);assert.equal(await validAlphaKey(key,{}),false);assert.equal(await validAlphaKey(key,{Account_Key:''}),false);assert.equal(await validAlphaKey(key,{Account_Key:42}),false);assert.equal(await validAlphaKey(key,{Account_Key:' '}),false);assert.equal(await validAlphaKey('a'.repeat(129),env),false);assert.equal(await validAlphaKey(null,env),false);assert.equal(await validAlphaKey(key.toUpperCase(),env),false);
});
test('signup accepts only the runtime Account_Key and rotation immediately stops the old key',async()=>{
 const db=memoryDatabase(),key='private-fixture-signup',env={USE_DATABASE:cb=>cb(db),Account_Key:key};
 const signup=(username,alphaKey)=>worker.fetch(new Request(origin+'/signup',{method:'POST',headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({characterName:username,password:'signup-test-password',alphaKey}).toString()}),env);
 assert.equal((await signup('FirstPlayer','wrong')).headers.get('Location'),'/signup?error=wrong_key');assert.equal(db.rows.users?.length||0,0);
 assert.equal((await signup('FirstPlayer',key)).headers.get('Location'),'/');assert.equal(db.rows.users.length,1);
 env.Account_Key='rotated-fixture-signup';assert.equal((await signup('SecondPlayer',key)).headers.get('Location'),'/signup?error=wrong_key');assert.equal((await signup('SecondPlayer',env.Account_Key)).headers.get('Location'),'/');assert.equal(db.rows.users.length,2);
 assert.ok(!JSON.stringify(db.rows).includes(key));assert.ok(!JSON.stringify(db.rows).includes(env.Account_Key));
 delete env.Account_Key;assert.equal((await signup('ThirdPlayer',key)).headers.get('Location'),'/signup?error=wrong_key');assert.equal(db.rows.users.length,2);
});
test('restoring a cached game reloads its disposed controls and connection; ordinary page shows do not reload',()=>{
 const target=new EventTarget();let closed=0,reloaded=0;const cleanup=bindGameLifecycle({target,disconnect:()=>closed++,reload:()=>reloaded++});
 target.dispatchEvent(new Event('pageshow'));assert.equal(reloaded,0);target.dispatchEvent(new Event('pagehide'));assert.equal(closed,1);
 const restored=new Event('pageshow');restored.persisted=true;target.dispatchEvent(restored);assert.equal(reloaded,1);cleanup();target.dispatchEvent(restored);assert.equal(reloaded,1);
});
