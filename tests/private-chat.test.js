import test from 'node:test';
import assert from 'node:assert/strict';
import {handlePrivateChat} from '../src/private-chat.js';
import {socialFriends} from '../src/social-friends.js';
import {presenceGameURL} from '../src/presence.js';
import {socialPresentation} from '../src/social-presentation.js';
import {memoryDB} from './helpers/memory-db.js';
const origin='https://epikblox-website.justusguy421.workers.dev';
function fixture(){
 const users=[1,2,3].map(id=>({_id:'user-'+id,playerId:id,username:'Player'+id,usernameKey:'player'+id,policyAcceptance:{version:'2026-10-12'},data:{}}));
 const db=memoryDB({users,friendships:[{_id:'1:2',members:[1,2],status:'accepted'}]});
 const api=(path,body,who=1,headers={})=>handlePrivateChat(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)})}),{},async()=>who?db.rows.users.find(u=>u.playerId===who):null,(_,fn)=>fn(db));
 const send=(text='hello',who=1,extra={})=>api('/api/chat/send',{playerId:who===1?2:1,text,clientId:crypto.randomUUID(),...extra},who);
 return {db,api,send};
}
test('private chat requires sign-in, accepted friendship, same-origin writes and current policy',async()=>{
 const f=fixture();assert.equal((await f.api('/api/social',undefined,null)).status,401);
 assert.equal((await f.api('/api/chat?playerId=2',undefined,3)).status,403);
 assert.equal((await f.send('hello',1,{playerId:3})).status,403);
 assert.equal((await f.api('/api/chat/send',{playerId:2,text:'hello',clientId:crypto.randomUUID()},1,{Origin:'https://other.invalid'})).status,403);
 f.db.rows.friendships[0].status='pending';assert.equal((await f.send()).status,403);
 f.db.rows.friendships[0].status='accepted';delete f.db.rows.users[0].policyAcceptance;assert.equal((await f.send()).status,403);
 assert.equal(f.db.rows.chatMessages.length,0);
});
test('messages are filtered before storage and on reads; raw content is not persisted',async()=>{
 const f=fixture(),response=await f.send('hello fuck and sh1t');assert.equal(response.status,201);const result=await response.json();
 assert.equal(result.message.text,'hello #### and ####');assert(!JSON.stringify(f.db.rows.chatMessages).includes('fuck'));
 f.db.rows.chatMessages[0].text='legacy shit';const read=await (await f.api('/api/chat?playerId=1',undefined,2)).json();assert.equal(read.messages[0].text,'legacy ####');
});
test('idempotent sends and concurrent sends cannot duplicate messages or sequences',async()=>{
 const f=fixture(),clientId=crypto.randomUUID();const results=await Promise.all([f.send('hello',1,{clientId}),f.send('hello',1,{clientId})]);
 assert.deepEqual(results.map(r=>r.status),[201,200]);assert.equal(f.db.rows.chatMessages.length,1);
 await Promise.all([f.send('second'),f.send('reply',2)]);assert.deepEqual(f.db.rows.chatMessages.map(m=>m.sequence),[1,2,3]);
});
test('unread counts clear only through read messages, including messages arriving before read acknowledgement',async()=>{
 const f=fixture();await f.send('one');await f.send('two');
 let summary=await (await f.api('/api/social',undefined,2)).json();assert.equal(summary.friends[0].unreadCount,2);
 await f.api('/api/chat/read',{playerId:1,sequence:1},2);
 summary=await (await f.api('/api/social',undefined,2)).json();assert.equal(summary.friends[0].unreadCount,1);
 await f.api('/api/chat/read',{playerId:1,sequence:2},2);await f.api('/api/chat/read',{playerId:1,sequence:1},2);
 summary=await (await f.api('/api/social',undefined,2)).json();assert.equal(summary.friends[0].unreadCount,0);
 assert.equal((await f.api('/api/chat/read',{playerId:1,sequence:999},2)).status,400);
});
test('blocking stops delivery in both directions and only the blocker can remove their block',async()=>{
 const f=fixture();await f.send();assert.equal((await f.api('/api/chat/block',{playerId:2,blocked:true})).status,200);
 assert.equal((await f.send('blocked')).status,403);assert.equal((await f.send('also blocked',2)).status,403);
 await f.api('/api/chat/block',{playerId:1,blocked:false},2);assert.equal((await f.send()).status,403);
 await f.api('/api/chat/block',{playerId:2,blocked:false});assert.equal((await f.send('unblocked')).status,201);
});
test('removed friends and banned players cannot read or send in the conversation',async()=>{
 const f=fixture();await f.send();f.db.rows.users[1].moderation={ban:{reason:'test',expiresAt:null}};assert.equal((await f.send()).status,403);
 delete f.db.rows.users[1].moderation;f.db.rows.friendships=[];assert.equal((await f.api('/api/chat?playerId=2')).status,403);assert.equal((await f.send()).status,403);
});
test('send rate limit and maximum message size are enforced on the server',async()=>{
 const f=fixture();assert.equal((await f.send('a'.repeat(501))).status,400);assert.equal((await f.send('   ')).status,400);
 for(let i=0;i<20;i++)assert.equal((await f.send('message '+i)).status,201);assert.equal((await f.send('one too many')).status,429);assert.equal(f.db.rows.chatMessages.length,20);
});
test('message history pagination is chronological, bounded and has no overlap',async()=>{
 const f=fixture();f.db.rows.chatMessages=Array.from({length:115},(_,i)=>({_id:'1:2:'+(i+1),pair:'1:2',sequence:i+1,senderId:1,recipientId:2,text:'hello '+i,createdAt:new Date(),clientId:crypto.randomUUID()}));
 const latest=await (await f.api('/api/chat?playerId=2')).json();assert.equal(latest.messages.length,50);assert.equal(latest.messages[0].sequence,66);assert(latest.hasMore);
 const older=await (await f.api('/api/chat?playerId=2&before=66')).json();assert.equal(older.messages[0].sequence,16);assert.equal(older.messages.at(-1).sequence,65);
 const newer=await (await f.api('/api/chat?playerId=2&after=110')).json();assert.deepEqual(newer.messages.map(m=>m.sequence),[111,112,113,114,115]);
});
test('a failed message transaction saves neither a message nor an unread count',async()=>{
 const f=fixture();f.db.failWrite=(name)=>{if(name==='chatMessages')throw Error('fixture failure');};await assert.rejects(()=>f.send());assert.equal(f.db.rows.chatMessages.length,0);assert.equal(f.db.rows.chatThreads.length,0);
});
test('friends are sorted across the full list before choosing eight, with expired presence offline',async()=>{
 const f=fixture();f.db.rows.users.push(...Array.from({length:10},(_,i)=>({_id:'u'+(i+4),playerId:i+4,username:'Friend'+(i+4),usernameKey:'friend'+(i+4),data:{}})));
 for(let id=4;id<=13;id++)f.db.rows.friendships.push({_id:'1:'+id,members:[1,id],status:'accepted'});
 f.db.rows.playerPresence=[{playerId:13,playing:true,gameURL:'/play/test/',expiresAt:new Date(Date.now()+90000)},{playerId:12,playing:false,expiresAt:new Date(Date.now()+90000)},{playerId:4,playing:true,expiresAt:new Date(0)}];
 const friends=await socialFriends(f.db,1);assert.equal(friends[0].player.playerId,13);assert.equal(friends[1].player.playerId,12);assert.equal(friends[2].state,'offline');assert.equal(friends.slice(0,8).length,8);
});
test('join targets allow only known same-origin game paths, never foreign URLs or credentials',()=>{
 assert.equal(presenceGameURL(origin+'/play/test/?ignored=secret',origin),'/play/test/');assert.equal(presenceGameURL(origin+'/play/community/123/my-game',origin),'/games/123');
 for(const value of ['https://other.invalid/play/test/','//other.invalid/play/test/','javascript:alert(1)',origin+'/account',origin+'/play/unknown/'])assert.equal(presenceGameURL(value,origin),null);
});
test('social assets are inserted once on site pages and do not modify game HUDs or API responses',async()=>{
 const html='<html><head></head><body>Existing page</body></html>',response=()=>new Response(html,{headers:{'Content-Type':'text/html','ETag':'old'}});
 let result=await socialPresentation(new Request(origin+'/new/'),response());const first=await result.text();assert(first.includes('/social.js?v=61'));assert(first.includes('Existing page'));assert.equal(result.headers.get('ETag'),null);
 result=await socialPresentation(new Request(origin+'/new/'),new Response(first,{headers:{'Content-Type':'text/html'}}));assert.equal((await result.text()).match(/data-epik-social-assets/g).length,1);
 result=await socialPresentation(new Request(origin+'/play/test/'),response());const game=await result.text();assert.match(game,/game-loading-2017/);assert(!game.includes('/social.js'));assert(game.includes('Existing page'));
 result=await socialPresentation(new Request(origin+'/api/me'),Response.json({loggedIn:true}));assert.deepEqual(await result.json(),{loggedIn:true});
});
