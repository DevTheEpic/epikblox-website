import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {ObjectId} from 'mongodb';
import worker from '../src/worker.js';
import {memoryDatabase} from './helpers/memory-database.js';
import {createPlayer} from '../src/players.js';
import {handleRegistrationAdmin} from '../src/registration-admin.js';
import {REGISTRATION_ID,SIGNUP_CLOSED_MESSAGE,registrationPolicy} from '../src/registration-policy.js';
import {adminPage} from '../src/moderation.js';

const origin='https://epik.test';
const owner={_id:new ObjectId(),playerId:4,username:'Bustus',usernameKey:'bustus',data:{}};
const settings=enabled=>({_id:REGISTRATION_ID,enabled,revision:0,admissionRevision:0});
const envFor=db=>({USE_DATABASE:cb=>cb(db),ASSETS:{fetch:async()=>new Response('<!doctype html><title>Sign up</title>',{headers:{'Content-Type':'text/html'}})}});
const signup=(path='/new/signup',headers={})=>new Request(origin+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded',...headers},body:'characterName=FixturePlayer&password=testing-password&enabled=true&alphaKey=old-key'});
const adminRequest=(body,originHeader=origin)=>new Request(origin+'/api/admin/signups',body===undefined?{}:{method:'POST',headers:{Origin:originHeader,'Content-Type':'application/json'},body:JSON.stringify(body)});
const admin=(db,body,user=owner,originHeader)=>handleRegistrationAdmin(adminRequest(body,originHeader),{},async()=>user,(_,cb)=>cb(db));

test('closed signup blocks normal, old, encoded and slash/index POST aliases without writes or sessions',async()=>{
 const db=memoryDatabase({siteSettings:[settings(false)]}),env=envFor(db);
 for(const path of ['/signup','/signup/','/signup/index.html','/new/signup','/new/signup/','/new/signup/index.html','/%73ignup','//signup','/new//signup']){
  const r=await worker.fetch(signup(path),env);
  assert.equal(r.status,403,path);assert.match(r.headers.get('Cache-Control'),/no-store/);
  assert.ok((await r.text()).includes(SIGNUP_CLOSED_MESSAGE));assert.equal(r.headers.get('Set-Cookie'),null);
 }
 assert.equal(db.rows.users?.length||0,0);assert.equal(db.rows.sessions?.length||0,0);
 assert.equal(db.rows.counters?.length||0,0);
});
test('portable signup, missing origin, claimed flags and JSON direct requests cannot bypass closure',async()=>{
 const db=memoryDatabase({siteSettings:[settings(false)]}),env=envFor(db);
 const r=await worker.fetch(new Request(origin+'/api/portable',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path:'/signup',method:'POST',contentType:'application/x-www-form-urlencoded',body:'characterName=PortablePlayer&password=testing-password'})}),env);
 const data=await r.json();assert.equal(data.status,403);assert.equal(data.session,undefined);
 assert.deepEqual(JSON.parse(data.body),{error:SIGNUP_CLOSED_MESSAGE,code:'SIGNUPS_DISABLED'});
 const missing=signup('/signup');missing.headers.delete('Origin');assert.equal((await worker.fetch(missing,env)).status,403);
 const json=await worker.fetch(new Request(origin+'/signup',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Accept:'application/json'},body:'{"enabled":true,"characterName":"OtherPlayer","password":"testing-password"}'}),env);
 assert.equal(json.status,403);assert.equal((await json.json()).error,SIGNUP_CLOSED_MESSAGE);
 for(const path of ['/api/signup','/register','/api/register','/new/%73ignup']){
  const r=await worker.fetch(signup(path),env);assert.notEqual(r.headers.get('Location'),'/new/');
 }
 assert.equal(db.rows.users?.length||0,0);assert.equal(db.rows.sessions?.length||0,0);
});
test('closed signup page and HEAD show server denial without javascript and never fall through to templates',async()=>{
 const env=envFor(memoryDatabase({siteSettings:[settings(false)]}));
 env.ASSETS.fetch=async()=>{throw Error('Disabled signup must not use public template');};
 for(const path of ['/new/signup','/new/signup/','/new/signup/index.html']){
  const r=await worker.fetch(new Request(origin+path),env);assert.equal(r.status,403);const html=await r.text();
  assert.ok(html.includes(SIGNUP_CLOSED_MESSAGE));assert.doesNotMatch(html,/<form\b/);
  const h=await worker.fetch(new Request(origin+path,{method:'HEAD'}),env);assert.equal(h.status,403);assert.equal(await h.text(),'');
 }
});
test('enabled signup honors asset trailing slash redirects without a loop',async()=>{
 const env=envFor(memoryDatabase());env.ASSETS.fetch=async request=>{
  const path=new URL(request.url).pathname;
  if(path==='/signup')return new Response(null,{status:307,headers:{Location:'/signup/'}});
  return new Response('<!doctype html><html><head></head><body><form action="/signup" method="post"><input name="characterName"></form></body></html>',{headers:{'Content-Type':'text/html'}});
 };
 const first=await worker.fetch(new Request(origin+'/new/signup'),env);
 assert.equal(first.status,307);assert.equal(first.headers.get('Location'),'/new/signup/');
 const next=await worker.fetch(new Request(origin+first.headers.get('Location')),env);
 assert.equal(next.status,200);assert.match(await next.text(),/name="characterName"/);
});
test('only current unbanned owners can change policy; origin, payload and stale revisions are enforced',async()=>{
 const db=memoryDatabase({users:[owner]});
 assert.equal((await admin(db,undefined,null)).status,404);
 const mod={...owner,playerId:8,username:'Moderator',moderation:{permissions:['ban','history']}};
 assert.equal((await admin(db,{enabled:false,revision:0},mod)).status,404);
 assert.equal((await admin(db,{enabled:false,revision:0},{...owner,moderation:{ban:{reason:'fixture',expiresAt:null}}})).status,404);
 assert.equal((await admin(db,{enabled:false,revision:0},owner,'https://other.test')).status,403);
 for(const body of [{enabled:'false',revision:0},{enabled:false},{enabled:false,revision:-1},null])assert.equal((await admin(db,body)).status,400);
 assert.equal((await admin(db,{enabled:false,revision:0})).status,200);
 assert.deepEqual((await registrationPolicy(db)).enabled,false);
 assert.equal((await admin(db,{enabled:true,revision:0})).status,409);
 assert.equal((await registrationPolicy(db)).enabled,false);
 assert.equal(db.rows.moderation_log.length,1);assert.equal(db.rows.moderation_log[0].reason,'Signups disabled');
 const absent=memoryDatabase({users:[]});assert.equal((await admin(absent,{enabled:false,revision:0})).status,403);
 const co={_id:new ObjectId(),username:'Kaynem12',playerId:72};
 assert.equal((await admin(memoryDatabase({users:[co]}),{enabled:false,revision:0},co)).status,200);
});
test('switching off blocks the account insertion primitive; switching on preserves IDs, login and saved data',async()=>{
 const db=memoryDatabase({users:[owner]}),env=envFor(db);
 assert.equal((await registrationPolicy(db)).enabled,true);
 const first=await worker.fetch(signup(),env);assert.equal(first.status,303);
 const saved=structuredClone(db.rows.users.find(u=>u.username==='FixturePlayer').data);
 assert.equal((await admin(db,{enabled:false,revision:0})).status,200);
 const before=JSON.stringify(db.rows.counters);
 await assert.rejects(createPlayer(db,{username:'DirectPlayer',usernameKey:'directplayer'}),{code:'SIGNUPS_DISABLED'});
 assert.equal(JSON.stringify(db.rows.counters),before);assert.equal(db.rows.users.length,2);
 const login=await worker.fetch(new Request(origin+'/login',{method:'POST',headers:{Origin:origin,'Content-Type':'application/x-www-form-urlencoded'},body:'characterName=FixturePlayer&password=testing-password'}),env);
 assert.equal(login.status,303);assert.ok(login.headers.get('Set-Cookie'));
 assert.deepEqual(db.rows.users.find(u=>u.username==='FixturePlayer').data,saved);
 assert.equal((await admin(db,{enabled:true,revision:1})).status,200);
 const inserted=await createPlayer(db,{username:'DirectPlayer',usernameKey:'directplayer'});assert.ok(inserted.insertedId);
 assert.equal(db.rows.users.at(-1).playerId,6);
 assert.equal(db.rows.users.at(-1).nameColor,"#72e0d7");
 assert.equal(db.rows.users.find(u=>u.username==="FixturePlayer").nameColor,"#d9aeff");
});
test('shutdown committed after the early check still blocks an in-flight signup at its transaction',async()=>{
 const db=memoryDatabase({users:[owner],siteSettings:[settings(true)]});let first=true;
 const base=db.collection.bind(db);
 db.collection=name=>{const c=base(name);if(name==='users'){const find=c.findOne.bind(c);c.findOne=async(q,o)=>{
  if(q.usernameKey==='fixtureplayer'&&first){first=false;assert.equal((await admin(db,{enabled:false,revision:0})).status,200);}return find(q,o);
 };}return c;};
 const r=await worker.fetch(signup(),envFor(db));assert.equal(r.status,403);assert.equal(db.rows.users.length,1);
 assert.equal(db.rows.sessions?.length||0,0);assert.equal(db.rows.counters[0].value,4);
});
test('failed admin audit and failed account insertion roll back gate and counters together',async()=>{
 const db=memoryDatabase({users:[owner],siteSettings:[settings(true)]});
 db.failWrite=name=>{if(name==='moderation_log')throw Error('fixture failure');};
 await assert.rejects(admin(db,{enabled:false,revision:0}));assert.equal((await registrationPolicy(db)).enabled,true);
 db.failWrite=name=>{if(name==='users')throw Error('fixture failure');};
 await assert.rejects(createPlayer(db,{username:'FailPlayer',usernameKey:'failplayer'}));
 assert.equal(db.rows.siteSettings[0].admissionRevision,0);assert.equal(db.rows.counters[0].value,4);
});
test('database outage fails closed, while anonymous policy changes never reach database',async()=>{
 const env={USE_DATABASE:async()=>{throw Error('fixture database unavailable');}};
 const r=await worker.fetch(signup(),env);assert.equal(r.status,503);assert.ok((await r.text()).includes(SIGNUP_CLOSED_MESSAGE));
 assert.equal((await worker.fetch(adminRequest({enabled:true,revision:0}),env)).status,404);
});
test('admin markup exposes working signup control only to existing owners',async()=>{
 assert.match(await adminPage(owner).text(),/signup-toggle108/);
 assert.doesNotMatch(await adminPage({...owner,playerId:8,username:'Moderator',moderation:{permissions:['ban']}}).text(),/signup-toggle108/);
 assert.equal(await fs.readFile(new URL('../dist/admin-signups108.js',import.meta.url),'utf8'),await fs.readFile(new URL('../epikblox-blank/public/admin-signups108.js',import.meta.url),'utf8'));
});
