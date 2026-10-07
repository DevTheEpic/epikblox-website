import test from 'node:test';
import assert from 'node:assert/strict';
import {ObjectId} from 'mongodb';
import {handleFriends} from '../src/friends.js';
import {memoryDatabase} from './helpers/memory-database.js';
const origin='https://epik.test';
function fixture(){
  const users=[1,2,3].map(playerId=>({_id:new ObjectId(),playerId,username:'Player'+playerId,usernameKey:'player'+playerId,email:'private'+playerId+'@example.com',password:'private',data:{bodyColors:{head:'#ffcc00'},equippedItems:['teapot']}})),db=memoryDatabase({users});
  const run=(id,body,query='',headers={})=>handleFriends(new Request(origin+'/api/friends'+query,{method:body===undefined?'GET':'POST',headers:{Origin:origin,...(body===undefined?{}:{'Content-Type':'application/json'}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})}),{},async()=>id?users[id-1]:null,(_,cb)=>cb(db));
  return {db,run};
}
test('friend requests persist, are reciprocal after acceptance and can be removed by either friend',async()=>{
  const s=fixture();const sent=await (await s.run(1,{action:'request',playerId:2})).json();assert.equal(sent.relationship,'outgoing');
  const incoming=await (await s.run(2)).json();assert.equal(incoming.items[0].relationship,'incoming');assert.equal(incoming.items[0].player.username,'Player1');assert.ok(!JSON.stringify(incoming).includes('private'));assert.deepEqual(incoming.items[0].player.equippedItems,['teapot']);
  assert.equal((await s.run(2,{action:'accept',playerId:1,requestId:sent.requestId})).status,200);
  assert.equal((await (await s.run(1,undefined,'?playerId=2')).json()).relationship,'friends');assert.equal((await (await s.run(2)).json()).items[0].relationship,'friends');
  assert.equal((await s.run(1,{action:'remove',playerId:2})).status,200);assert.equal((await (await s.run(2)).json()).items.length,0);
});
test('only the intended recipient can accept/decline; sender can cancel; outsiders and self requests fail',async()=>{
  const s=fixture();assert.equal((await s.run(null)).status,401);assert.equal((await s.run(1,{action:'request',playerId:1})).status,400);
  assert.equal((await s.run(1,{action:'request',playerId:2},'',{Origin:'https://other.test'})).status,403);
  const sent=await (await s.run(1,{action:'request',playerId:2})).json();
  assert.equal((await s.run(1,{action:'accept',playerId:2,requestId:sent.requestId})).status,409);assert.equal((await s.run(3,{action:'accept',playerId:1,requestId:sent.requestId})).status,409);assert.equal((await s.run(2,{action:'cancel',playerId:1,requestId:sent.requestId})).status,409);
  assert.equal((await s.run(1,{action:'cancel',playerId:2,requestId:sent.requestId})).status,200);
  const fresh=await (await s.run(1,{action:'request',playerId:2})).json();assert.equal((await s.run(2,{action:'decline',playerId:1,requestId:fresh.requestId})).status,200);
});
test('old request IDs cannot accept a newer request, and simultaneous crossed requests do not create duplicates',async()=>{
  const s=fixture(),old=await (await s.run(1,{action:'request',playerId:2})).json();await s.run(1,{action:'cancel',playerId:2,requestId:old.requestId});
  const fresh=await (await s.run(1,{action:'request',playerId:2})).json();assert.notEqual(old.requestId,fresh.requestId);assert.equal((await s.run(2,{action:'accept',playerId:1,requestId:old.requestId})).status,409);assert.equal(s.db.rows.friendships[0].status,'pending');
  const other=fixture();assert.equal((await Promise.all([other.run(1,{action:'request',playerId:2}),other.run(2,{action:'request',playerId:1})])).every(response=>response.status===200),true);assert.equal(other.db.rows.friendships.length,1);assert.equal(other.db.rows.friendships[0].status,'pending');
});
test('cancel and resend abuse is limited; page cursors are validated',async()=>{
  const s=fixture();for(let i=0;i<4;i++){const sent=await (await s.run(1,{action:'request',playerId:2})).json();await s.run(1,{action:'cancel',playerId:2,requestId:sent.requestId});}
  assert.equal((await s.run(1,{action:'request',playerId:2})).status,429);assert.equal((await s.run(1,undefined,'?after=invalid')).status,400);
});
