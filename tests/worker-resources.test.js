import test from 'node:test';
import assert from 'node:assert/strict';
import worker,{EpikApi} from '../src/worker.js';
import {DatabasePool} from '../src/database-pool.js';
import {ensureDatabaseSetup} from '../src/database-setup.js';
import {memoryDatabase} from './helpers/memory-database.js';
import {networkKey} from '../src/network-bans.js';

const origin='https://epikblox.test';
test('database routes use the private backend and overwrite forged network headers',async()=>{
 let received,reads=0;const names=[];
 const env={API_BACKEND:{idFromName:name=>{names.push(name);return name;},get:()=>({fetch:async request=>{
   received=request;return Response.json({backend:true});
 }})},ASSETS:{fetch:()=>{reads++;return new Response('asset');}}};
 for(const path of ['/api/me','/api/members','/api/account/email','/build','/play/test','/games/123/test','/users/123']){
  const result=await worker.fetch(new Request(origin+path,{headers:{'X-Epik-Network-Key':'forged',Cookie:'session=preserved'}}),env);
  assert.equal((await result.json()).backend,true);assert.equal(received.url,origin+path);
  assert.equal(received.headers.get('X-Epik-Network-Key'),null);assert.equal(received.headers.get('Cookie'),'session=preserved');
 }
 const response=await worker.fetch(new Request(origin+'/login'),env);
 assert.equal(await response.text(),'asset');assert.equal(reads,1);
 await worker.scheduled({}, {...env,MULTIPLAYER_SECRET:'signed-mail-fixture-'.repeat(3)});
 assert.equal(new Set(names).size,1,'cron and authenticated APIs share the current database pool');assert.ok(names[0].endsWith('-v3'));
});
test('publishing a new Worker version refreshes the request pool and its bindings while cron uses the same version',async()=>{
 const names=[],env={MULTIPLAYER_SECRET:'signed-mail-fixture-'.repeat(3),CF_VERSION_METADATA:{id:'first-release'},API_BACKEND:{idFromName:name=>{names.push(name);return name;},get:()=>({fetch:async()=>Response.json({ok:true})})}};
 await worker.fetch(new Request(origin+'/api/members'),env);await worker.scheduled({},env);
 assert.equal(names[0],names[1]);
 env.CF_VERSION_METADATA={id:'next-release'};
 await worker.fetch(new Request(origin+'/api/account/email'),env);await worker.scheduled({},env);
 assert.equal(names[2],names[3]);assert.notEqual(names[0],names[2],'A new deployment must not reuse an older service binding');
});
test('backend preserves JSON and POST bodies, and unavailable backend fails closed',async()=>{
 const request=new Request(origin+'/login',{method:'POST',headers:{Origin:origin},body:'username=test&password=fixture'});
 const env={API_BACKEND:{idFromName:()=>'',get:()=>({fetch:async forwarded=>{
  assert.equal(forwarded.method,'POST');assert.equal(forwarded.headers.get('Origin'),origin);
  assert.equal(await forwarded.text(),'username=test&password=fixture');
  return new Response(null,{status:302,headers:{Location:'/'}});
 }})}};
 assert.equal((await worker.fetch(request,env)).status,302);
 env.API_BACKEND.get=()=>({fetch:async()=>{throw Error('Unavailable');}});
 const original=console.error;console.error=()=>{};
 try{const result=await worker.fetch(new Request(origin+'/api/me'),env);assert.equal(result.status,503);assert.equal((await result.json()).code,'API_UNAVAILABLE');}
 finally{console.error=original;}
});
test('network bans still block signup after the private backend boundary',async()=>{
 const env={MULTIPLAYER_SECRET:'resource-network-fixture-'.repeat(3)};
 const request=new Request(origin+'/signup',{method:'POST',headers:{Origin:origin,'CF-Connecting-IP':'203.0.113.45','X-Epik-Network-Key':'forged'},body:'username=fixture'});
 Object.defineProperty(request,'cf',{value:{colo:'TEST'}});
 const key=await networkKey(request,env),db=memoryDatabase({networkBans:[{_id:'fixture',key,expiresAt:null,sourceId:'fixture'}]});
 const backend=new EpikApi({storage:{setAlarm:async()=>{}}},{...env,USE_DATABASE:work=>work(db)});
 env.API_BACKEND={idFromName:()=>'',get:()=>({fetch:async forwarded=>{
  assert.equal(forwarded.headers.get('X-Epik-Network-Key'),key);return backend.fetch(forwarded);
 }})};
 const response=await worker.fetch(request,env);
 assert.equal(response.status,403);assert.match(await response.text(),/network|appeal|banned/i);
});
test('Durable Object dispatch does not recurse and retains normal authentication',async()=>{
 const db=memoryDatabase(),env={USE_DATABASE:work=>work(db),API_BACKEND:{get:()=>{throw Error('Recursive dispatch');}}};
 const backend=new EpikApi({storage:{setAlarm:async()=>{}}},env);
 const result=await backend.fetch(new Request(origin+'/api/me'));
 assert.deepEqual(await result.json(),{loggedIn:false});
 assert.equal((await backend.fetch(new Request(origin+'/api/account/email'))).status,401);
});
test('one Durable Object connection serves concurrent and later requests; idle alarm closes it',async()=>{
 let made=0,connected=0,closed=0;const alarms=[],db={value:1};
 const pool=new DatabasePool({MONGODB_URI:'fixture'}, {storage:{setAlarm:async time=>alarms.push(time)}},()=>{
  made++;return {connect:async()=>{connected++;},db:()=>db,close:async()=>{closed++;}};
 });
 await Promise.all([pool.use(database=>assert.equal(database,db)),pool.use(database=>assert.equal(database,db))]);
 await pool.use(database=>assert.equal(database,db));
 assert.equal(made,1);assert.equal(connected,1);assert.equal(closed,0);assert.equal(alarms.length,1);
 let release;const pending=pool.use(()=>new Promise(resolve=>{release=resolve;}));
 await Promise.resolve();await Promise.resolve();
 pool.lastUsed=Date.now()-61000;await pool.alarm();assert.equal(closed,0);
 release();await pending;pool.lastUsed=Date.now()-61000;await pool.alarm();assert.equal(closed,1);
 await pool.use(database=>assert.equal(database,db));assert.equal(made,2);
});
test('a failed connection can reconnect without replaying a failed write',async()=>{
 let made=0,writes=0,closed=0;
 const pool=new DatabasePool({MONGODB_URI:'fixture'},{storage:{setAlarm:async()=>{}}},()=>{
  const id=++made;return {connect(){if(id===1)throw Error('Connection failed');},db:()=>({}),close:async()=>{closed++;}};
 });
 await assert.rejects(pool.use(()=>{writes++;}),/Connection failed/);
 await assert.rejects(pool.use(()=>{writes++;throw Error('Write failed');}),/Write failed/);
 assert.equal(made,2);assert.equal(writes,1);assert.equal(closed,1);
});
test('index setup coalesces requests per database and retries failures',async()=>{
 const one={},two={};let count=0;
 const setup=async()=>{count++;};
 await Promise.all([ensureDatabaseSetup(one,'email',setup),ensureDatabaseSetup(one,'email',setup)]);
 await ensureDatabaseSetup(one,'email',setup);assert.equal(count,1);
 await ensureDatabaseSetup(two,'email',setup);assert.equal(count,2);
 await assert.rejects(ensureDatabaseSetup(one,'failure',async()=>{throw Error('Index failed');}),/Index failed/);
 await ensureDatabaseSetup(one,'failure',setup);assert.equal(count,3);
});
