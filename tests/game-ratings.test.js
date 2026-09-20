import test from 'node:test';
import assert from 'node:assert/strict';
import {ObjectId} from 'mongodb';
import {handleGameRatings,ratingScore} from '../src/game-ratings.js';
import {memoryDatabase} from './helpers/memory-database.js';
const origin='https://epikblox.example';
const user={_id:new ObjectId()};
function call(db,{person=user,game='crossroads',vote,method=vote===undefined?'GET':'POST',headers={},raw}={}){
  return handleGameRatings(new Request(origin+'/api/games/'+game+'/rating',{method,headers:{Origin:origin,...(method==='POST'?{'Content-Type':'application/json'}:{}),...headers},...(method==='POST'?{body:raw??JSON.stringify({vote})}:{})}),{},async()=>person,async(_,fn)=>fn(db));
}
test('ratings round up out of ten and distinguish unrated from zero',()=>{
  assert.equal(ratingScore(0,0),null);assert.equal(ratingScore(0,1),0);assert.equal(ratingScore(1,0),10);
  assert.equal(ratingScore(2,1),7);assert.equal(ratingScore(1,2),4);assert.equal(ratingScore(9,2),9);
});
test('votes persist, repeated votes count once, and changing/removing a vote adjusts totals',async()=>{
  const db=memoryDatabase();let result=await (await call(db)).json();assert.equal(result.score,null);
  await Promise.all(Array.from({length:20},()=>call(db,{vote:1})));
  result=await (await call(db)).json();assert.equal(result.likes,1);assert.equal(result.myVote,1);assert.equal(db.rows.game_ratings.length,1);
  result=await (await call(db,{vote:-1})).json();assert.equal(result.likes,0);assert.equal(result.dislikes,1);assert.equal(result.score,0);assert.equal(result.myVote,-1);
  const second={_id:new ObjectId()};await call(db,{person:second,vote:1});
  result=await (await call(db,{person:second})).json();assert.equal(result.score,5);assert.equal(result.myVote,1);
  result=await (await call(db,{vote:0})).json();assert.equal(result.total,1);assert.equal(result.dislikes,0);assert.equal(result.score,10);assert.equal(result.myVote,0);
  result=await (await call(db,{game:'doomspire'})).json();assert.equal(result.total,0);
  result=await (await call(db,{person:null})).json();assert.equal(result.canVote,false);assert.equal(result.myVote,0);assert.equal(result.likes,1);
  assert.deepEqual(Object.keys(result).sort(),['canVote','dislikes','gameId','likes','myVote','score','total']);
});
test('rating writes require a session and same-origin valid bounded JSON',async()=>{
  const db=memoryDatabase();
  for(const [options,status] of [
    [{person:null,vote:1},401],[{vote:1,headers:{Origin:'https://other.example'}},403],
    [{vote:1,headers:{'Content-Type':'text/plain'}},400],[{vote:'1'},400],[{vote:2},400],
    [{vote:1,raw:'{"vote":1,"userId":"other"}'},400],[{vote:1,raw:'['},400],
    [{vote:1,raw:' '.repeat(129)+'{"vote":1}'},400],[{game:'missing'},404],[{method:'DELETE'},405]
  ])assert.equal((await call(db,options)).status,status,JSON.stringify(options));
  assert.equal(db.rows.game_ratings,undefined);
});
test('database failures return a recoverable response without claiming a saved vote',async()=>{
  const db=memoryDatabase();db.failWrite=()=>{throw new Error('fixture database failure');};
  const result=await call(db,{vote:1});assert.equal(result.status,503);assert.match((await result.json()).error,/could not/);
});

test('all published game IDs, including hyphenated names, support ratings',async()=>{
 const db=memoryDatabase();for(const game of ['moon-falling','midnight-sword-fight','speeding-wall','fencing']){
  const response=await call(db,{game,vote:1});assert.equal(response.status,200,game);assert.equal((await response.json()).gameId,game);
 }
});
