import test from 'node:test';
import assert from 'node:assert/strict';
import {createModerationGate} from './moderation-gate.js';
function fixture(count=1){
 let time=1000,mode='ok',calls=0;const sizes=[],players=new Map(Array.from({length:count},(_,i)=>['p'+i,{id:'p'+i,authVersion:2,moderationChecked:1000}])),removed=[],pauses=[];
 const gate=createModerationGate({origin:'https://epik.test',secret:'fixture-secret-at-least-32-characters',players,now:()=>time,onRemove:(p,r)=>{removed.push([p.id,r]);players.delete(p.id);},onPause:(p,value)=>pauses.push([p.id,value]),fetchStatus:async(_,{body})=>{
  calls++;const {ids}=JSON.parse(body);sizes.push(ids.length);
  if(mode==='fail'||mode==='once'&&calls===1)return new Response('',{status:503});
  if(mode==='denied')return new Response('',{status:403});
  return Response.json({accounts:ids.map(id=>({id,banned:mode==='banned',version:mode==='revoked'?3:2}))});
 }});
 return {gate,players,removed,pauses,sizes,mode:v=>mode=v,time:v=>time=v,calls:()=>calls};
}
test('temporary account failures retry without bypassing join verification',async()=>{
 const f=fixture();f.mode('once');assert.equal(await f.gate.join({id:'p0',authVersion:2}),null);assert.equal(f.calls(),2);
 f.mode('denied');await assert.rejects(f.gate.join({id:'p0',authVersion:2}));assert.equal(f.calls(),3);
 f.mode('fail');await assert.rejects(f.gate.join({id:'p0',authVersion:2}));assert.equal(f.calls(),5);
});
test('an extended account outage holds existing sessions and successful verification resumes them',async()=>{
 const f=fixture();f.mode('fail');f.time(60000);await f.gate.refresh();assert.equal(f.pauses.length,0);
 f.time(62000);await f.gate.refresh();assert.deepEqual(f.pauses,[['p0',true]]);assert.equal(f.players.size,1);assert.deepEqual(f.removed,[]);assert.equal(f.gate.diagnostics.paused,1);
 await f.gate.refresh();assert.equal(f.pauses.length,1,'repeated failures do not repeatedly reset the session');
 f.mode('ok');f.time(65000);await f.gate.refresh();assert.deepEqual(f.pauses,[['p0',true],['p0',false]]);assert.equal(f.players.get('p0').moderationChecked,65000);assert.equal(f.gate.diagnostics.paused,0);
});
test('banned and revoked accounts are removed while paused; explicit ban notifications remain immediate',async()=>{
 for(const reason of ['banned','revoked']){
  const f=fixture();f.mode('fail');f.time(62000);await f.gate.refresh();f.mode(reason);await f.gate.refresh();assert.deepEqual(f.removed,[['p0',reason]]);assert.equal(f.players.size,0);assert.equal(f.pauses.length,1);
 }
 const f=fixture();f.mode('fail');f.time(62000);await f.gate.refresh();f.gate.invalidate(['p0'],true);assert.deepEqual(f.removed,[['p0','banned']]);
});
test('large servers use batches of at most 64 without removing valid players',async()=>{
 const f=fixture(144);f.time(62000);await f.gate.refresh();assert.deepEqual(f.sizes.sort((a,b)=>b-a),[64,64,16]);assert.equal(f.players.size,144);assert.equal(f.pauses.length,0);assert.equal(f.removed.length,0);
});
