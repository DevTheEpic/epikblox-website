import test from 'node:test';
import assert from 'node:assert/strict';
import {ObjectId} from 'mongodb';
import {handleBotCleanup,isBotCandidate} from '../src/bot-cleanup.js';
import {findNetworkBan} from '../src/network-bans.js';
import {memoryDatabase} from './helpers/memory-database.js';
const owner={_id:new ObjectId(),playerId:4,username:'Bustus',usernameKey:'bustus'},bot={_id:new ObjectId(),playerId:178,username:'bot_user_10',usernameKey:'bot_user_10',networkKeys:['a'.repeat(64)]},real={_id:new ObjectId(),playerId:22,username:'userfriendly',usernameKey:'userfriendly'};
const origin='https://epik.test';const request=(data,from=origin)=>new Request(origin+'/api/admin/bot-cleanup',{method:data?'POST':'GET',headers:{Origin:from,'Content-Type':'application/json'},...(data?{body:JSON.stringify(data)}:{})});
test('cleanup requires owner, exact reviewed names and same origin; archives and revokes sessions transactionally',async()=>{
 const db=memoryDatabase({users:[owner,bot,real],sessions:[{_id:new ObjectId(),userId:bot._id},{_id:new ObjectId(),userId:real._id}]});const use=(_,work)=>work(db),data={users:[{playerId:bot.playerId,username:bot.username}]};
 assert.equal((await handleBotCleanup(request(),{},real,use)).status,404);assert.equal((await handleBotCleanup(request(data,'https://other.test'),{},owner,use)).status,403);
 const preview=await (await handleBotCleanup(request(),{},owner,use)).json();assert.deepEqual(preview.users,data.users);
 assert.equal((await handleBotCleanup(request({users:[{...data.users[0],username:'bot_user_11'}]}),{},owner,use)).status,409);
 const response=await handleBotCleanup(request(data),{},owner,use);assert.equal(response.status,200);assert.equal((await response.json()).deleted,1);assert.equal(db.rows.users.length,2);assert.equal(db.rows.deletedAccounts[0].account.username,bot.username);assert.equal(db.rows.sessions.length,1);assert.equal(db.rows.moderation_log.length,1);assert.ok(await findNetworkBan(db,bot.networkKeys));
});
test('staff and non-bot names cannot be removed',()=>{for(const u of [owner,real,{...bot,moderation:{permissions:['ban']}}])assert.equal(isBotCandidate(u),false);});

test('bot anywhere and numbered user/bought accounts match, case-insensitively',()=>{for(const username of ['bot','RoBoT123','crash_bot_11','BigBOTFan','user123','bought999'])assert.equal(isBotCandidate({...bot,username}),true);});


test('cleanup also finds and removes accounts already banned for botting under other names',async()=>{
 const names=['py_test_0','py_test_9','Sad'],reasons=['Botting','Bottling','Bot'];
 const targets=names.map((username,i)=>({_id:new ObjectId(),playerId:600+i,username,usernameKey:username.toLowerCase(),moderation:{ban:{reason:reasons[i],issuedAt:new Date(),expiresAt:null}}}));
 const expired={_id:new ObjectId(),playerId:610,username:'ExpiredPlayer',usernameKey:'expiredplayer',moderation:{ban:{reason:'Botting',expiresAt:new Date(0)}}};
 const unrelated={_id:new ObjectId(),playerId:611,username:'AnotherPlayer',usernameKey:'anotherplayer',moderation:{ban:{reason:'Suspended',expiresAt:null}}};
 const db=memoryDatabase({users:[owner,...targets,expired,unrelated]}),use=(_,fn)=>fn(db);
 const scan=await (await handleBotCleanup(request(),{},owner,use)).json();assert.deepEqual(scan.users.map(u=>u.username),names);
 const response=await handleBotCleanup(request(scan),{},owner,use);assert.equal(response.status,200);assert.equal((await response.json()).deleted,3);
 assert.equal(db.rows.deletedAccounts.length,3);assert.equal(db.rows.users.length,3);
 assert.equal(isBotCandidate({...targets[0],moderation:{ban:{reason:'Not a bot',expiresAt:null}}}),false);
});
