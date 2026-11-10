import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {ObjectId} from 'mongodb';
import {createLocalAssets,createSiteAPI,trustedClientAddress} from './site-api.js';
import {createHTTPTransport} from './http-transport.js';
import {memoryDatabase} from '../tests/helpers/memory-database.js';

const origin='https://accounts.epik.test';
const secret='isolated-account-adapter-fixture-secret';
test('the account host serves the website wordmark and styles HTML while preserving session headers',async t=>{
 const assets=createLocalAssets();
 const logo=await assets.fetch(new Request(origin+'/assets/branding/epikblox-beta.png'));
 const original=await assets.fetch(new Request(origin+'/temp/_logo.png'));
 assert.equal(logo.status,200);
 assert.equal(logo.headers.get('content-type'),'image/png');
 assert.deepEqual(await logo.arrayBuffer(),await original.arrayBuffer());
 const css=await assets.fetch(new Request(origin+'/site-appearance.css'));
 assert.equal(css.status,200);
 const body='<html><head></head><body><main>Sign in</main></body></html>';
 const api=createSiteAPI({origin,useDatabase:async()=>{},dispatch:()=>{
   const headers=new Headers({'Content-Type':'text/html','Content-Length':String(body.length),ETag:'"before-theme"'});
   headers.append('Set-Cookie','session=sample; HttpOnly; Secure');
   headers.append('Set-Cookie','theme=; Max-Age=0');
   return new Response(body,{status:401,headers});
 }});
 t.after(()=>api.close());
 const result=await api.fetch(new Request(origin+'/login'));
 assert.equal(result.status,401);
 assert.equal(result.headers.getSetCookie().length,2);
 assert.equal(result.headers.has('Content-Length'),false);
 assert.equal(result.headers.has('ETag'),false);
 assert.match(await result.text(),/href="\/site-appearance\.css"/);
 const raw=await api.fetch(new Request(origin+'/api/test'));
 assert.equal(await raw.text(),body);
});
async function passwordRecord(password){
 const salt=crypto.getRandomValues(new Uint8Array(16));
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
 const hash=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations:100000},key,256);
 return {algorithm:'PBKDF2-HMAC-SHA256',iterations:100000,salt:Buffer.from(salt).toString('base64'),hash:Buffer.from(hash).toString('base64')};
}

test('direct HTTP login uses existing Mongo account format, persists through restart, and logout revokes it',async t=>{
 const user={_id:new ObjectId(),playerId:4,username:'AdapterUser',usernameKey:'adapteruser',credentialVersion:0,password:await passwordRecord('fixture-password'),data:{bobux:500,isBetaUser:true}};
 const db=memoryDatabase({users:[user],accountMigrations:[{_id:'beta-testers-v1'}],counters:[{_id:'published-place-ids-v1',value:71,ready:true}],publishedGames:[{_id:crypto.randomUUID(),placeId:71,revision:2,name:'Adapter Community',creator:'AdapterUser',owner:4,partCount:6,publishedAt:new Date()}]});
 await db.collection('creations').insertOne({_id:crypto.randomUUID(),kind:'shirt',name:'Adapter Shirt',ownerId:user._id,ownerName:user.username,type:'image/png',data:'private-bytes',createdAt:new Date()});
 db.command=async value=>{assert.deepEqual(value,{ping:1});return {ok:1};};
 const env={MONGODB_URI:'mongodb://fixture.invalid/epikblox',MULTIPLAYER_SECRET:secret};
 let api=createSiteAPI({origin,env,useDatabase:work=>work(db)});
 const server=http.createServer(async(req,res)=>{if(!await api.handle(req,res)){res.writeHead(404);res.end();}});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const local='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{await api.close();await new Promise(resolve=>server.close(resolve));});
 const request=(path,{method='GET',body,cookie,source=origin}={})=>fetch(local+path,{method,redirect:'manual',headers:{Origin:source,...body?{'Content-Type':'application/x-www-form-urlencoded'}:{},...cookie?{Cookie:cookie}:{}},...body?{body}:{}});

 const login=await request('/login',{method:'POST',body:new URLSearchParams({identifier:'AdapterUser',password:'fixture-password'})});
 assert.equal(login.status,303);assert.equal(login.headers.get('location'),'/');
 const setCookie=login.headers.get('set-cookie');assert.match(setCookie,/__Host-epikblox_session=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; Secure; SameSite=Lax/);
 const cookie=setCookie.split(';')[0];
 assert.equal((await(await request('/api/me',{cookie})).json()).username,'AdapterUser');
 const persisted=await request('/api/account/session/persist',{method:'POST',body:'',cookie});
 assert.equal(persisted.status,200);assert.equal(db.rows.sessions[0].persistent,true);assert.equal(db.rows.sessions[0].expiresAt,null);
 await api.close();api=createSiteAPI({origin,env,useDatabase:work=>work(db)});
 assert.equal((await(await request('/api/me',{cookie})).json()).loggedIn,true);
 const catalog=await(await request('/api/catalog',{cookie})).json();assert.equal(catalog.loggedIn,true);assert.equal(catalog.items.length,4);
 const creations=await(await request('/api/catalog/creations')).json();assert.equal(creations.items[0].name,'Adapter Shirt');assert.equal(creations.items[0].data,undefined);
 const community=await(await request('/api/community-games')).json();assert.equal(community.games[0].placeId,71);assert.equal(community.games[0].name,'Adapter Community');
 assert.deepEqual(await(await request('/api/db-status')).json(),{configured:true,connected:true});
 assert.equal((await request('/logout',{method:'POST',cookie,source:'https://other.invalid'})).status,403);
 assert.equal((await request('/logout',{method:'POST',cookie})).status,303);assert.equal(db.rows.sessions.length,0);
 assert.equal((await(await request('/api/me',{cookie})).json()).loggedIn,false);
});

test('native gameplay accepts the direct API origin while keeping website support and rejecting other origins',async()=>{
 const transport=createHTTPTransport({origin:'https://website.epik.test',allowedOrigins:['https://website.epik.test',origin],verifyJoin:()=>({id:'fixture'}),connect(){}});
 try{
  for(const [source,status] of [[origin,200],['https://website.epik.test',200],['https://other.invalid',403]]){
   const incoming={method:'POST',headers:{origin:source,'content-type':'application/json'},async *[Symbol.asyncIterator](){yield JSON.stringify({join:{type:'join',token:'fixture'}});}};
   let actual;const outgoing={writeHead(value){actual=value;},end(){}};
   await transport.handle(incoming,outgoing);assert.equal(actual,status);
  }
 }finally{transport.dispose();}
});

test('direct search reaches the database handler and never invokes a Worker binding',async()=>{
 const collections=[];
 const db={collection(name){collections.push(name);return {aggregate(){return {toArray:async()=>name==='users'?[{rows:[{username:'FixtureUser',playerId:7,friends:3,email:'private'}],total:[{count:1}]}]:[{rows:[{key:'community-9',name:'Fixture Community',placeId:9,revision:1,visits:5,plays:2}],total:[{count:1}]}]};},find(){return {toArray:async()=>[]};}};}};
 const api=createSiteAPI({origin,env:{},useDatabase:work=>work(db),dispatch(){throw Error('Search must not use the Worker binding.');}});
 const response=await api.fetch(new Request(origin+'/api/search?q=fixture'));
 assert.equal(response.status,200);const results=await response.json();assert.equal(results.players[0].username,'FixtureUser');assert.equal(results.players[0].email,undefined);assert.equal(results.games[0].name,'Fixture Community');assert(collections.includes('users'));assert(collections.includes('publishedGames'));
 await api.close();
});

test('configuration failures return safe JSON and network identity trusts only the Render edge',async()=>{
 const missing=createSiteAPI({origin,env:{}});assert.deepEqual(await(await missing.fetch(new Request(origin+'/api/db-status'))).json(),{connected:false,configured:false});await missing.close();
 const down=createSiteAPI({origin,env:{MONGO_URL:'mongodb://fixture.invalid'},useDatabase:()=>Promise.reject(Error('private connection details'))});
 const response=await down.fetch(new Request(origin+'/api/db-status'));assert.equal(response.status,503);assert.deepEqual(await response.json(),{connected:false,configured:true});await down.close();
 const request={headers:{'cf-connecting-ip':'203.0.113.7','x-forwarded-for':'attacker, 198.51.100.8','x-epik-network-key':'forged'},socket:{remoteAddress:'127.0.0.1'}};
 assert.equal(trustedClientAddress(request,{}),'127.0.0.1');assert.equal(trustedClientAddress(request,{RENDER:'true'}),'203.0.113.7');request.headers['cf-connecting-ip']='invalid';assert.equal(trustedClientAddress(request,{RENDER:'true'}),null);
});
