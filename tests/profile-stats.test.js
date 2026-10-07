import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {ObjectId} from 'mongodb';
import {applyStatsEvents,handleStatsEvents} from '../src/game-stats.js';
import {readPlayerStats,profileScore,handleAccountStats} from '../src/player-stats.js';
import {handlePlayers} from '../src/players.js';
import {signModerationRequest} from '../multiplayer-server/moderation-auth.js';
import {memoryDatabase} from './helpers/memory-database.js';
import worker from '../src/worker.js';

const origin='https://epik.test',secret='stats-test-secret-0123456789abcdef';
const a={_id:new ObjectId(),playerId:1,username:'First',usernameKey:'first'},b={_id:new ObjectId(),playerId:2,username:'Second',usernameKey:'second'};
const play=(user=a,gameId='crossroads')=>({id:randomUUID(),kind:'play',gameId,userId:String(user._id)});
const death=(user=a,killer=b)=>({id:randomUUID(),kind:'death',gameId:'crossroads',userId:String(user._id),killerId:killer?String(killer._id):null});
const database=()=>memoryDatabase({users:[a,b]});
const use=db=>async(_,callback)=>callback(db);

test('scores are bounded, use each input, and handle empty or invalid totals',()=>{
 assert.equal(profileScore(),0);assert.equal(profileScore({kos:NaN,plays:Infinity,friends:-5,wipeouts:-1}),0);
 const stats={friends:10,plays:100,kos:50,wipeouts:20},base=profileScore(stats);
 for(const key of ['friends','plays','kos'])assert(profileScore({...stats,[key]:stats[key]*2})>base,key);
 assert(profileScore({...stats,wipeouts:100})<base);
 assert.equal(profileScore({friends:100000,plays:100000,kos:100000,wipeouts:0}),100);
 assert.equal(profileScore({wipeouts:100000}),0);
});

test('plays, unique game players, KOs and wipeouts persist once per accepted event',async()=>{
 const db=database(),events=[play(),play(),play(b),death(),death(a,a),death(b,null)];
 await Promise.all([applyStatsEvents(db,events),applyStatsEvents(db,events)]);
 assert.equal(db.rows.statsEvents.length,events.length);
 assert.deepEqual({...await readPlayerStats(db,a),score:0},{kos:0,wipeouts:2,plays:2,friends:0,score:0});
 assert.deepEqual({...await readPlayerStats(db,b),score:0},{kos:1,wipeouts:1,plays:1,friends:0,score:0});
 assert.equal(db.rows.gameStats[0].plays,2,'repeat visits do not inflate unique players');assert.equal(db.rows.gameStats[0].visits,3);
 await applyStatsEvents(db,[play(a,'community-12'),play(a,'community-12')]);
 assert.equal(db.rows.gameStats.find(row=>row._id==='community-12').plays,1);
});

test('a failed write rolls back both deduplication and every total, then retries safely',async()=>{
 const db=database(),events=[play(),death()];
 db.failWrite=name=>{if(name==='gameStats')throw Error('Interrupted save');};
 await assert.rejects(()=>applyStatsEvents(db,events),/Interrupted/);
 for(const name of ['statsEvents','gamePlayers','playerStats','gameStats'])assert.equal(db.rows[name]?.length||0,0,name);
 db.failWrite=null;await applyStatsEvents(db,events);await applyStatsEvents(db,events);
 assert.equal((await readPlayerStats(db,a)).wipeouts,1);assert.equal((await readPlayerStats(db,b)).kos,1);
});

test('own account and another player profile use the same totals and accepted friends only',async()=>{
 const db=database();await applyStatsEvents(db,[play(),death(a,b)]);
 db.rows.friendships=[{members:[1,2],status:'accepted'},{members:[1,3],status:'pending'},{members:[2,3],status:'accepted'}];
 const own=await handleAccountStats(new Request(origin+'/api/account/stats'),{},async()=>a,use(db));
 const profile=await handlePlayers(new Request(origin+'/api/users/1'),{},async()=>b,use(db));
 const stats=(await own.json()).stats;assert.equal(stats.friends,1);assert.equal(stats.wipeouts,1);
 assert.deepEqual((await profile.json()).gameplayStats,stats);
 assert.equal((await handleAccountStats(new Request(origin+'/api/account/stats'),{},async()=>null,use(db))).status,401);
 assert.equal((await handleAccountStats(new Request(origin+'/api/account/stats',{method:'POST'}),{},async()=>a,use(db))).status,405);
});

test('stats writes require fresh server signatures and reject forged, edited or oversized events',async()=>{
 const db=database();
 async function call(events,sign=true,extra={}){
  const body=JSON.stringify({events});const headers=sign?await signModerationRequest(secret,body,'game-stats'): {'Content-Type':'application/json'};
  return handleStatsEvents(new Request(origin+'/api/internal/game-stats',{method:'POST',headers:{...headers,...extra},body}),{MULTIPLAYER_SECRET:secret},use(db));
 }
 assert.equal((await call([play()],false)).status,403);
 const event=play(),body=JSON.stringify({events:[event]}),headers=await signModerationRequest(secret,body,'game-stats');
 assert.equal((await handleStatsEvents(new Request(origin+'/api/internal/game-stats',{method:'POST',headers,body:body.replace('crossroads','doomspire')}),{MULTIPLAYER_SECRET:secret},use(db))).status,403);
 assert.equal((await call([play()],true,{'X-Epik-Time':'1000000000000'})).status,403);
 for(const events of [[{...play(),kos:100}], [{...play(),gameId:'build:abc'}],Array.from({length:33},()=>play()),[{...play(),userId:'fake'}]])assert.equal((await call(events)).status,400);
 const valid=[play()];assert.equal((await call(valid)).status,200);assert.equal((await call(valid)).status,200);assert.equal((await readPlayerStats(db,a)).plays,1);
 const unknown={_id:new ObjectId()};await applyStatsEvents(db,[death(a,unknown),play(unknown)]);
 assert.equal((await readPlayerStats(db,a)).wipeouts,1);assert(!db.rows.playerStats.some(row=>row._id===String(unknown._id)));
});

test('Worker routes signed server events through storage and returns totals through authenticated pages',async()=>{
 const db=database(),token='stats-session-fixture';
 const tokenHash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))).toString('base64url');
 db.rows.sessions=[{tokenHash,userId:a._id,expiresAt:new Date(Date.now()+60000)}];
 const env={MULTIPLAYER_SECRET:secret,USE_DATABASE:callback=>callback(db)};
 const body=JSON.stringify({events:[play(),death(a,b)]}),headers=await signModerationRequest(secret,body,'game-stats');
 assert.equal((await worker.fetch(new Request(origin+'/api/internal/game-stats',{method:'POST',body,headers}),env)).status,200);
 const cookie={'Cookie':'__Host-epikblox_session='+token};
 const own=await worker.fetch(new Request(origin+'/api/account/stats',{headers:cookie}),env);
 assert.equal(own.status,200);assert.equal(own.headers.get('Cache-Control'),'no-store');const {stats}=await own.json();
 assert.equal(stats.plays,1);assert.equal(stats.wipeouts,1);
 const profile=await worker.fetch(new Request(origin+'/api/users/1',{headers:cookie}),env);
 assert.equal(profile.status,200);assert.deepEqual((await profile.json()).gameplayStats,stats);
 assert.equal((await worker.fetch(new Request(origin+'/api/internal/game-stats',{method:'POST',body,headers:{'Content-Type':'application/json'}}),env)).status,403);
});
