import test from 'node:test';
import assert from 'node:assert/strict';
import {ObjectId} from 'mongodb';
import R from '@dimforge/rapier3d-compat';
import {handleBuild} from '../src/build.js';
import {handleMultiplayerTicket} from '../src/multiplayer.js';
import {newBuildWorld,buildWorldToMap} from '../src/build-model.js';
import {buildChanges,applyBuildChanges,reverseBuildChanges} from '../src/build-operations.js';
import {createBuildSync} from '../src/build-sync.js';
import {memoryDatabase} from './helpers/memory-database.js';
import {signModerationRequest,verifyModerationRequest} from '../multiplayer-server/moderation-auth.js';
import {createBuildRoomSync,replaceBuildPhysics} from '../multiplayer-server/build-rooms.js';
import {Physics} from '../multiplayer-server/physics.js';

const origin='https://epik.test',secret='test-only-secret-32-characters-long';
const owner={_id:new ObjectId(),playerId:4,username:'Bustus',usernameKey:'bustus',policyAcceptance:{version:'2026-10-12'}},editor={_id:new ObjectId(),playerId:50,username:'Example',usernameKey:'example',policyAcceptance:{version:'2026-10-12'}},other={_id:new ObjectId(),playerId:51,username:'Somebody',usernameKey:'somebody',policyAcceptance:{version:'2026-10-12'}};
const req=(path,body)=>new Request(origin+path,{method:body?'POST':'GET',headers:{Origin:origin,'Content-Type':'application/json','User-Agent':'EpikbloxApp/Desktop/1.290.11430'},...(body?{body:JSON.stringify(body)}:{})});
function setup(){const id=crypto.randomUUID(),world=newBuildWorld(),game={_id:'4:'+id,id,owner:4,creator:'Bustus',collaborators:[],name:'Together',revision:1,world};const db=memoryDatabase({users:[owner,editor,other],privateBuildGames:[game],publishedGames:[{_id:id,id,owner:4,name:game.name}]});const env={MULTIPLAYER_SECRET:secret,MULTIPLAYER_URL:'wss://render.example',ASSETS:{fetch:()=>new Response('asset')}};return {id,world,game,db,env,use:(_,cb)=>cb(db),run:(user,path,body)=>handleBuild(req(path,body),env,async()=>user,(_,cb)=>cb(db))};}
const brick=(id,x=0)=>({id,name:'Brick',p:[x,2,0],s:[4,1.2,2],q:[0,0,0,1],shape:1,color:'#c4281c',surface:'studs',locked:false});

test('invite acceptance grants private map/ticket access, and removal revokes both; publish stays with owner',async()=>{
 const s=setup();assert.equal((await s.run(editor,'/build')).status,200);assert.equal((await s.run(editor,'/api/build/games/'+s.id)).status,404);
 assert.equal((await s.run(editor,'/api/build/games',{name:'Unauthorized'})).status,403);
 assert.equal((await s.run(owner,'/api/build/invite',{gameId:s.id,username:'Example'})).status,200);
 const incoming=(await (await s.run(editor,'/api/build/dashboard')).json()).incoming;assert.equal(incoming.length,1);
 assert.equal((await s.run(other,'/api/build/invitations/'+encodeURIComponent(incoming[0].id)+'/respond',{accept:true})).status,404);
 assert.equal((await s.run(editor,'/api/build/invitations/'+encodeURIComponent(incoming[0].id)+'/respond',{accept:true})).status,200);
 const game=await (await s.run(editor,'/api/build/games/'+s.id)).json();assert.equal(game.canPublish,false);assert.equal(game.world.version,1);
 assert.equal((await handleMultiplayerTicket(req('/api/multiplayer-ticket?game=build:'+s.id,{}),s.env,async()=>editor,s.use)).status,200);
 const publish={name:'Attack',world:s.world,revision:1,thumbnail:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXioAAAAASUVORK5CYII='};assert.equal((await s.run(editor,'/api/build/games/'+s.id+'/publish',publish)).status,404);assert.equal(s.db.rows.publishedGames[0].name,'Together');
 assert.equal((await s.run(editor,'/api/build/invite',{gameId:s.id,username:'Somebody'})).status,404);
 assert.equal((await s.run(owner,'/api/build/games/'+s.id+'/remove-editor',{playerId:editor.playerId})).status,200);
 assert.equal((await s.run(editor,'/api/build/games/'+s.id)).status,404);assert.equal((await handleMultiplayerTicket(req('/api/multiplayer-ticket?game=build:'+s.id,{}),s.env,async()=>editor,s.use)).status,404);
});
test('edit requests appear for owner, decline does not grant access, accepted requests do',async()=>{
 const s=setup();const available=await (await s.run(editor,'/api/build/requestable?username=Bustus')).json();assert.deepEqual(available.games,[{id:s.id,name:'Together'}]);
 await s.run(editor,'/api/build/request',{gameId:s.id});let incoming=(await (await s.run(owner,'/api/build/dashboard')).json()).incoming;assert.equal(incoming[0].kind,'request');
 await s.run(owner,'/api/build/invitations/'+encodeURIComponent(incoming[0].id)+'/respond',{accept:false});assert.equal((await s.run(editor,'/api/build/games/'+s.id)).status,404);
 await s.run(editor,'/api/build/request',{gameId:s.id});incoming=(await (await s.run(owner,'/api/build/dashboard')).json()).incoming;await s.run(owner,'/api/build/invitations/'+encodeURIComponent(incoming[0].id)+'/respond',{accept:true});assert.equal((await s.run(editor,'/api/build/games/'+s.id)).status,200);
});
test('concurrent brick additions merge, duplicate operation retries are idempotent, and conflicting edits cannot overwrite',async()=>{
 const s=setup();s.db.rows.privateBuildGames[0].collaborators=[50];
 const edit=(who,operationId,edits)=>s.run(who,'/api/build/games/'+s.id+'/edits',{operationId,edits});
 const a={id:'a',before:null,after:brick('a')},b={id:'b',before:null,after:brick('b',8)};
 const responses=await Promise.all([edit(owner,'first',[a]),edit(editor,'second',[b])]);assert.deepEqual(responses.map(r=>r.status),[200,200]);assert.equal(s.db.rows.privateBuildGames[0].world.parts.length,4);
 await edit(owner,'first',[a]);assert.equal(s.db.rows.privateBuildGames[0].revision,3);
 const changed={...brick('a'),p:[9,2,0]};assert.equal((await edit(owner,'third',[{id:'a',before:brick('a'),after:changed}])).status,200);
 assert.equal((await edit(editor,'fourth',[{id:'a',before:brick('a'),after:{...brick('a'),color:'#000000'}}])).status,409);assert.deepEqual(s.db.rows.privateBuildGames[0].world.parts.find(p=>p.id==='a').p,[9,2,0]);
 assert.equal((await edit(editor,'locked',[{id:'spawn',before:s.world.parts[1],after:null}])).status,400);
 const foreign=new Request(origin+'/api/build/games/'+s.id+'/edits',{method:'POST',headers:{Origin:'https://other.test','Content-Type':'application/json'},body:'{}'});assert.equal((await handleBuild(foreign,s.env,async()=>owner,s.use)).status,403);
});
test('only signed Render requests can read a private build; unchanged revision omits world and grants are checked',async()=>{
 const s=setup(),body={games:[{id:s.id,revision:0,players:[4,50]}]},json=JSON.stringify(body);
 const signed=async data=>new Request(origin+'/api/build/internal/status',{method:'POST',headers:await signModerationRequest(secret,JSON.stringify(data),'build-status'),body:JSON.stringify(data)});
 assert.equal((await handleBuild(req('/api/build/internal/status',body),s.env,async()=>null,s.use)).status,403);
 const data=await (await handleBuild(await signed(body),s.env,async()=>{throw Error('No user cookie required for signed server traffic');},s.use)).json();assert.deepEqual(data.games[0].allowed,[4]);assert.equal(data.games[0].world.version,1);
 const unchanged=await (await handleBuild(await signed({games:[{...body.games[0],revision:1}]}),s.env,async()=>null,s.use)).json();assert.equal(unchanged.games[0].world,undefined);
});
test('shared client rebases independent changes and undo changes only its own bricks',async()=>{
 const world=newBuildWorld(),mine={...world,parts:[...world.parts,brick('a')]},changes=buildChanges(world,mine),remote={...world,parts:[...world.parts,brick('b',8)]};
 const merged=applyBuildChanges(remote,changes);const undone=applyBuildChanges(merged,reverseBuildChanges(changes));assert.deepEqual(undone,remote);
 let rendered,finish;const sync=createBuildSync({game:{id:'game',revision:1,world},api:()=>new Promise(resolve=>finish=resolve),onState:state=>{rendered=state.world;},onStatus:()=>{}});
 sync.submit(changes);sync.receive({revision:2,world:remote});assert.equal(rendered.parts.length,4);
 const flushed=sync.flush();finish({revision:3,world:merged});await flushed;assert.equal(sync.pending,false);assert.deepEqual(rendered,merged);sync.dispose();
});
test('Render Build joins recheck grants and real physics replacement keeps both players while applying new collisions',async()=>{
 await R.init();const s=setup();s.db.rows.privateBuildGames[0].collaborators=[50];const rooms=new Map(),removed=[];
 const fetchStatus=async(url,options)=>{assert.equal(await verifyModerationRequest(secret,options.body,new Headers(options.headers),'build-status'),true);return handleBuild(new Request(url,options),s.env,async()=>null,s.use);};
 const createRoom=(id,map)=>{const room={id,map,players:new Map(),physics:new Physics(R,map),broadcast:message=>room.messages.push(message),messages:[]};rooms.set(id,room);return room;};
 const sync=createBuildRoomSync({origin,secret,rooms,createRoom,replaceRoom:(room,state)=>replaceBuildPhysics(room,R,Physics,state),removePlayer:player=>{removed.push(player.playerId);player.room.players.delete(player.id);},fetchStatus});
 const room=await sync.join({gameId:'build:'+s.id,playerId:4});const otherRoom=await sync.join({gameId:'build:'+s.id,playerId:50});assert.equal(room,otherRoom);
 for(const [id,playerId,p] of [['owner',4,[1,1,2]],['editor',50,[7,1,8]]]){const player={id,playerId,room,actor:room.physics.add(id,p),queue:[],held:{}};player.actor.vy=7;room.players.set(id,player);}
 await s.run(owner,'/api/build/games/'+s.id+'/edits',{operationId:'add',edits:[{id:'a',before:null,after:brick('a',16)}]});await sync.refresh();assert.equal(room.physics.players.size,2);assert.equal(room.physics.map.parts.length,3);assert.equal(room.players.get('editor').actor.vy,7);assert.deepEqual(room.physics.snapshot(room.players.get('editor').actor).p,[7,1,8]);assert.equal(room.messages.at(-1).type,'build');
 await s.run(owner,'/api/build/games/'+s.id+'/remove-editor',{playerId:50});await sync.refresh();assert.deepEqual(removed,[50]);await assert.rejects(()=>sync.join({gameId:'build:'+s.id,playerId:50}),/Editing access removed/);room.physics.world.free();
});
