import assert from 'node:assert/strict';
import test from 'node:test';
import {MongoClient} from 'mongodb';
import {memoryDatabase} from './helpers/memory-database.js';
import {handleBuild} from '../src/build.js';
import {LOCAL_PREVIEW_SEAT} from '../src/place-publications.js';
import {handleCommunityGames} from '../src/community-games.js';
import {handleMultiplayerTicket} from '../src/multiplayer.js';
import {POLICY_VERSION} from '../src/community-policy.js';
import {signModerationRequest} from '../multiplayer-server/moderation-auth.js';

const player = (id,name) => ({_id:'player'+id,playerId:id,username:name,usernameKey:name.toLowerCase(),policyAcceptance:{version:POLICY_VERSION}});
const owner = player(4,'Bustus'), teammate = player(42,'Tester'), other = player(91,'Visitor');
const origin='http://127.0.0.1', env={MULTIPLAYER_SECRET:'studio-publication-tests-only-'.repeat(2),MULTIPLAYER_URL:'wss://multiplayer.invalid'};
const thumbnail='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/MDoAAAAASUVORK5CYII=';
const secretScript='// This comment is private to the game server.';
const script={id:'onJoin',name:'Join script',context:'server',source:secretScript+'\non PlayerAdded set spawn.Color = "#2277cc"'};
const ui={id:'hud',name:'Greeting',context:'client',source:'on LocalPlayerAdded show "Hello {player}!"'};

async function fixture(t, localEnv=env) {
  let db, client;
  if(process.env.EPIK_TEST_MONGODB_URI){
    const uri = new URL(process.env.EPIK_TEST_MONGODB_URI);
    assert.equal(uri.protocol,'mongodb:'); assert.equal(uri.hostname,'127.0.0.1');
    client = await MongoClient.connect(uri.toString());
    db = client.db('epik_studio_test_'+crypto.randomUUID().replaceAll('-',''));
    t.after(async()=>{try{await db.dropDatabase();}finally{await client.close();}});
  } else { db=memoryDatabase(); }
  await db.collection('users').insertMany([owner,teammate,other]);
  async function call(path, {method='GET',body,actor=owner,headers={}}={}) {
    const request=new Request(origin+path,{method,headers:{Origin:origin,'Content-Type':'application/json','User-Agent':'EpikbloxApp/Desktop/0.4.8',...headers},...(body?{body:JSON.stringify(body)}:{})});
    const database=(_env,callback)=>callback(db);
    if(path.startsWith('/api/build/'))return handleBuild(request,localEnv,()=>actor,database);
    if(path.startsWith('/api/community-games'))return handleCommunityGames(request,env,database);
    return handleMultiplayerTicket(request,localEnv,()=>actor,database);
  }
  async function internal(path,purpose,body) {
    const headers=await signModerationRequest(env.MULTIPLAYER_SECRET,JSON.stringify(body),purpose);
    return call('/api/build/internal/'+path,{method:'POST',body,headers,actor:null});
  }
  const created=await call('/api/build/games',{method:'POST',body:{name:'Studio regression'}});
  assert.equal(created.status,201);
  const draft=await created.json(), route='/api/build/games/'+draft.id;
  await db.collection('privateBuildGames').updateOne({id:draft.id},{$set:{collaborators:[teammate.playerId]}});
  return {db,call,internal,draft,route};
}

test('Studio publication pins immutable versions and keeps server script source private',async t=>{
  const {db,call,internal,draft,route}=await fixture(t);
  const world={...draft.world,scripts:[script,ui]};
  const body={name:draft.name,world,revision:1,thumbnail};
  assert.equal(draft.studioFormat,2);
  assert.equal((await (await call(route)).json()).studioFormat,2);
  const publish=entry=>call(route+'/publish',{method:'POST',body:entry});
  assert.equal((await call(route+'/publish',{method:'POST',body,actor:teammate})).status,404);
  const replies=await Promise.all([publish(body),publish(body)]);
  assert.deepEqual(replies.map(r=>r.status).sort(),[200,409]);
  const first=await replies.find(r=>r.ok).json();
  assert.equal(first.revision,2);
  const nextWorld={...world,spawn:[12,.55,6],scripts:[ui]};
  assert.equal((await publish({...body,revision:2,world:nextWorld})).status,200);
  const id=first.placeId;
  const original=await call('/api/community-games/'+id+'?revision=2');
  assert.equal(original.status,200);
  const text=await original.text();
  assert(!text.includes(secretScript));assert(!text.includes('on PlayerAdded'));assert(!text.includes('"context":"server"'));
  assert.equal(JSON.parse(text).gameId,'community:'+id+':2');
  const oldMap=await (await call('/api/community-games/'+id+'/map?revision=2')).json();
  assert.deepEqual(oldMap.spawns,[world.spawn]);assert(!JSON.stringify(oldMap).includes('onJoin'));
  const newMap=await (await call('/api/community-games/'+id+'/map?revision=3')).json();
  assert.deepEqual(newMap.spawns,[nextWorld.spawn]);
  const input={placeId:id,revision:2};
  assert.equal((await call('/api/build/internal/publication',{method:'POST',body:input})).status,403);
  assert.equal((await internal('publication','preview-room',input)).status,403);
  const privateRoom=await (await internal('publication','published-room',input)).json();
  assert.equal(privateRoom.world.scripts[0].source,script.source);
  assert.equal((await call('/api/multiplayer-ticket?game=community:'+id+':2',{method:'POST'})).status,200);
  assert.equal((await call('/api/multiplayer-ticket?game=community:'+id+':8',{method:'POST'})).status,409);
  assert.equal(await db.collection('publishedPlaceVersions').countDocuments({placeId:id}),2);
});

test('Studio previews require current editing access, expire, and leave the draft untouched',async t=>{
  const {db,call,internal,draft,route}=await fixture(t);
  const world={...draft.world,spawn:[8,.55,7],scripts:[script,ui]};
  const body={name:'Unsaved play test',world};
  const posting={method:'POST',body};
  assert.equal((await call(route+'/preview',{...posting,actor:other})).status,404);
  const first=await (await call(route+'/preview',posting)).json();
  const second=await (await call(route+'/preview',posting)).json();
  const uri='/api/build/previews/'+second.id;
  assert.equal((await call('/api/build/previews/'+first.id)).status,404);
  assert.equal((await call(uri,{actor:other})).status,404);
  const response=await call(uri,{actor:teammate});
  assert.equal(response.status,200);
  const text=await response.text();assert(!text.includes(script.name));assert(!text.includes(secretScript));
  assert.deepEqual(JSON.parse(text).map.spawns,[world.spawn]);
  assert.equal((await call('/api/multiplayer-ticket?game='+second.gameId,{method:'POST',actor:other})).status,404);
  assert.equal((await call('/api/multiplayer-ticket?game='+second.gameId,{method:'POST',actor:teammate})).status,200);
  assert.equal((await internal('preview','preview-room',{id:second.id,playerId:teammate.playerId})).status,200);
  const access=()=>internal('preview','preview-room',{id:second.id,playerIds:[4,42,91],checkOnly:true});
  assert.deepEqual((await (await access()).json()).allowed,[4,42]);
  await db.collection('privateBuildGames').updateOne({id:draft.id},{$set:{collaborators:[]}});
  assert.deepEqual((await (await access()).json()).allowed,[4]);
  assert.equal((await call(uri+'/stop',{method:'POST',actor:teammate})).status,404);
  assert.equal((await call(uri+'/stop',{method:'POST'})).status,200);
  assert.equal((await access()).status,404);
  const third=await (await call(route+'/preview',posting)).json();
  await db.collection('studioPlayTests').updateOne({id:third.id},{$set:{expiresAt:new Date(0)}});
  assert.equal((await call('/api/build/previews/'+third.id)).status,404);
  const still=await (await call(route)).json();
  assert.equal(still.revision,draft.revision);assert.deepEqual(still.world,draft.world);
  assert.equal(await db.collection('publishedGames').countDocuments({}),0);
});

test('Studio edit operations move the spawn marker, preserve scripts, and reject conflicting edits',async t=>{
  const {db,call,draft,route}=await fixture(t);
  const body={operationId:'edit-1',edits:[{id:'$spawn',before:draft.world.spawn,after:[10,.55,4]},{id:'$scripts',before:null,after:[script]}]};
  const edit=body=>call(route+'/edits',{method:'POST',body,actor:teammate});
  const saved=await edit(body);assert.equal(saved.status,200);
  const {world}=await saved.json();
  assert.deepEqual(world.spawn,[10,.55,4]);
  assert.deepEqual(world.parts.find(part=>part.id==='spawn').p,[10,.25,4]);
  assert.deepEqual(world.scripts,[script]);assert.equal((await edit(body)).status,200);
  assert.equal((await edit({...body,operationId:'edit-2'})).status,409);
  assert.equal(await db.collection('publishedGames').countDocuments({}),0);
});

test('first post-upgrade publication archives the previous legacy version',async t=>{
  const {db,call,draft,route,internal}=await fixture(t);
  const old={_id:draft.id,id:draft.id,placeId:19,revision:1,world:draft.world,owner:4,creator:'Bustus',name:'Legacy place'};
  await db.collection('publishedGames').insertOne(old);
  const result=await call(route+'/publish',{method:'POST',body:{name:'Upgraded place',revision:1,world:{...draft.world,scripts:[script]},thumbnail}});
  assert.equal(result.status,200);
  const prior=await (await internal('publication','published-room',{placeId:19,revision:1})).json();
  assert.equal(prior.name,'Legacy place');assert.deepEqual(prior.world,draft.world);
});

test('checking a preview session enforces network bans without recording account activity',async t=>{
  const {db,call,draft,route}=await fixture(t);
  const {applyAccountNetwork}=await import('../src/account-access.js');
  const {TRUSTED_NETWORK_KEY}=await import('../src/network-bans.js');
  const key='a'.repeat(64), scoped={...env,[TRUSTED_NETWORK_KEY]:key};
  const test=await (await call(route+'/preview',{method:'POST',body:{name:draft.name,world:draft.world}})).json();
  const ticketPath='/api/multiplayer-ticket?game='+test.gameId;
  const token=await (await call(ticketPath,{method:'POST',actor:teammate})).json();
  assert.equal(typeof token.token,'string');assert.equal(token.screenSession,undefined);
  await db.collection('networkBans').insertOne({_id:'test-network',key,expiresAt:null});
  const actor=await db.collection('users').findOne({_id:teammate._id});
  for(const path of [ticketPath,route+'/preview','/api/build/previews/'+test.id,'/api/build/previews/'+test.id+'/stop']){
    const auth=await applyAccountNetwork(new Request(origin+path),scoped,db,{...actor});
    assert.equal(auth.networkBan._id,'test-network');
  }
  assert.deepEqual(await db.collection('users').findOne({_id:teammate._id}),actor);
  for(const name of ['playerPresence','statsEvents','playerStats','gameStats','gamePlayers','friendships'])assert.equal(await db.collection(name).countDocuments({}),0);
});

test('full Worker preview flow leaves sessions, user data and gameplay statistics unchanged',async t=>{
  const {db,draft,route}=await fixture(t);
  const {default:worker}=await import('../src/worker.js');
  const {TRUSTED_NETWORK_KEY}=await import('../src/network-bans.js');
  const cookie=crypto.randomUUID(), tokenHash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(cookie))).toString('base64url');
  const session={_id:'studio-session',userId:owner._id,tokenHash,expiresAt:new Date(Date.now()+600000)};
  await db.collection('sessions').insertOne(session);
  const bindings={...env,[TRUSTED_NETWORK_KEY]:'7'.repeat(64),USE_DATABASE:callback=>callback(db),ASSETS:{fetch:()=>new Response(null,{status:404})}};
  const request=(path,method='GET',body)=>worker.fetch(new Request(origin+path,{
    method, headers:{Cookie:'__Host-epikblox_session='+cookie,Origin:origin,'User-Agent':'EpikbloxApp/Desktop/0.4.8','Content-Type':'application/json'},
    ...(body?{body:JSON.stringify(body)}:{})
  }),bindings);
  const before=await db.collection('users').find({}).sort({playerId:1}).toArray();
  const created=await request(route+'/preview','POST',{name:'Isolated',world:{...draft.world,scripts:[script,ui]}});
  assert.equal(created.status,201);
  const test=await created.json();
  assert.equal((await request('/api/build/previews/'+test.id)).status,200);
  assert.equal((await request('/api/multiplayer-ticket?game='+test.gameId,'POST')).status,200);
  assert.equal((await request('/api/build/previews/'+test.id+'/stop','POST')).status,200);
  assert.deepEqual(await db.collection('users').find({}).sort({playerId:1}).toArray(),before);
  assert.deepEqual(await db.collection('sessions').findOne({_id:session._id}),session);
  for(const name of ['accountMigrations','publishedGames','statsEvents','playerPresence','gameStats','playerStats','gamePlayers','friendships']){
    assert.equal(await db.collection(name).countDocuments({}),0,name);
  }
});

test('native map metadata stays valid Unicode at the maximum part-name boundary',async()=>{
  const {cleanBuildName,newBuildWorld,buildWorldToMap}=await import('../src/build-model.js');
  const world=newBuildWorld();
  world.parts[0].name='x'.repeat(59)+'🧱';
  const map=buildWorldToMap(world);
  assert(map.parts[0].name.isWellFormed());
  assert(cleanBuildName('Name\ud800').isWellFormed());
});


test('Studio v2 writes require an explicit route and acknowledge the supported format',async t=>{
  const {call,draft}=await fixture(t);
  const path='/api/build/v2/games/'+draft.id;
  let result=await call(path,{method:'PUT',body:{name:draft.name,revision:1,world:{...draft.world,scripts:[script]}}});
  assert.equal(result.status,200);assert.equal((await result.json()).studioFormat,2);
  assert.equal((await call('/api/build/games/'+draft.id,{method:'PUT',body:{name:draft.name,revision:2,world:draft.world}})).status,409);
  assert.equal((await call('/api/build/games/'+draft.id+'/publish',{method:'POST',body:{name:draft.name,revision:2,world:draft.world,thumbnail}})).status,409);
  assert.equal((await (await call(path)).json()).world.scripts[0].source,script.source);
  result=await call(path+'/publish',{method:'POST',body:{name:draft.name,revision:2,world:draft.world,thumbnail}});
  assert.equal(result.status,200);assert.equal((await result.json()).studioFormat,2);
  assert.equal((await call('/api/build/v4/games/'+draft.id,{method:'PUT',body:{}})).status,400);
  assert.equal((await call('/api/build/v5/games/'+draft.id,{method:'PUT',body:{}})).status,400);
  assert.equal((await call('/api/build/v6/games/'+draft.id,{method:'PUT',body:{}})).status,404);
});

test('Studio 3 preserves model hierarchy, part physics, lighting and emitters across publish and old editor writes', async t=>{
  const {call,draft}=await fixture(t);
  const path='/api/build/v3/games/'+draft.id, legacy='/api/build/v2/games/'+draft.id;
  const world={...draft.world,models:[{id:'map',name:'Map'},{id:'tower',name:'Tower',parent:'map'}],
    lighting:{hour:19.5},sounds:[{id:'bell',name:'Bell',parent:'tower',asset:'bass',p:[0,3,9],volume:.45,radius:40,enabled:true}]};
  world.parts=[...world.parts,{...world.parts[1],id:'ball',name:'Ball',parent:'tower',anchored:false,solid:false,alpha:.4}];
  const put=(route,revision,world)=>call(route,{method:'PUT',body:{name:draft.name,revision,world}});
  const ok=await put(path,1,world);assert.equal(ok.status,200);assert.equal((await ok.json()).studioFormat,3);
  let state=await (await call(path)).json();
  assert.deepEqual(state.world.models,world.models);assert.deepEqual(state.world.sounds,world.sounds);
  assert.deepEqual(state.world.lighting,world.lighting);
  assert.equal((await put(legacy,state.revision,draft.world)).status,409);
  assert.equal((await call(legacy+'/publish',{method:'POST',body:{revision:state.revision,world:draft.world,name:draft.name,thumbnail}})).status,409);
  assert.equal((await call(legacy+'/preview',{method:'POST',body:{world:draft.world,name:draft.name}})).status,409);
  for (const invalid of [{...world,models:[{id:'map',name:'Map',parent:'tower'},{id:'tower',name:'Tower',parent:'map'}]},
     {...world,models:[]},{...world,sounds:[{...world.sounds[0],asset:'https://untrusted.test/track'}]},
     {...world,sounds:[{...world.sounds[0],id:'ball'}]},{...world,lighting:{hour:24}},
     {...world,parts:[...world.parts.slice(0,2),{...world.parts[2],alpha:1.1}] }]) {
     assert.equal((await put(path,state.revision,invalid)).status,400);
  }
  const pub=await call(path+'/publish',{method:'POST',body:{revision:state.revision,name:draft.name,world:state.world,thumbnail}});
  assert.equal(pub.status,200);
  const version=await pub.json();
  const map=await (await call('/api/community-games/'+version.placeId+'/map?revision='+version.revision)).json();
  assert.equal(map.parts[2].anchored,false);assert.equal(map.parts[2].solid,false);assert.equal(map.parts[2].alpha,.4);
  assert.equal(map.parts[2].parent,'tower');assert.deepEqual(map.lighting,world.lighting);assert.deepEqual(map.sounds,world.sounds);
  assert.equal(map.studioDynamics,true);
  assert.equal((await put(path,version.revision,draft.world)).status,200);
  assert.equal((await put(legacy,version.revision+1,draft.world)).status,200);
});

test('local second player gets one preview seat without edit rights or a grant on the next test',async t=>{
  let active;
  const local={...env,[LOCAL_PREVIEW_SEAT]:(id,playerId)=>id===active && playerId===other.playerId};
  const {db,call,internal,draft,route}=await fixture(t,local);
  const start=()=>call(route+'/preview',{method:'POST',body:{name:draft.name,revision:draft.revision,world:{...draft.world,scripts:[script,ui]}}});
  const first=await (await start()).json();
  const uri='/api/build/previews/'+first.id;
  const ticket=()=>call('/api/multiplayer-ticket?game='+first.gameId,{method:'POST',actor:other});
  assert.equal((await ticket()).status,404);
  active=first.id;
  assert.equal((await ticket()).status,200);
  const map=await call(uri,{actor:other});assert.equal(map.status,200);assert(!(await map.text()).includes(secretScript));
  assert.equal((await call(route,{actor:other})).status,404);
  assert.deepEqual((await (await internal('preview','preview-room',{id:first.id,playerIds:[owner.playerId,other.playerId,555],checkOnly:true})).json()).allowed,[owner.playerId,other.playerId]);
  assert.equal((await call(uri+'/stop',{method:'POST',actor:other})).status,404);
  assert.equal((await call(uri+'/stop',{method:'POST'})).status,200);
  assert.equal((await ticket()).status,404);
  const second=await (await start()).json();
  assert.equal((await call('/api/build/previews/'+second.id,{actor:other})).status,404);
  const original=await db.collection('privateBuildGames').findOne({id:draft.id});
  assert.deepEqual(original.collaborators,[teammate.playerId]);assert.deepEqual(original.world,draft.world);
});
