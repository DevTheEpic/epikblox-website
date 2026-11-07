import assert from 'node:assert/strict';
import test from 'node:test';
import {handleAdminAuditEvents,saveAuditEvents,validAuditEvent,ADMIN_AUDIT_ACTION} from '../src/admin-audit.js';
import {signModerationRequest} from '../multiplayer-server/moderation-auth.js';

const secret='s'.repeat(40);
const adminId='a'.repeat(24),otherId='b'.repeat(24);
const event=(overrides={})=>({id:'11111111-1111-1111-1111-111111111111',at:Date.now(),adminId,op:'fly',detail:'on',gameId:'crossroads',...overrides});

function fakeDatabase(users) {
  const writes=[];
  return {writes,collection:name=>({
    find:()=>({toArray:async()=>name==='users'?users:[]}),
    bulkWrite:async operations=>{writes.push(...operations);}
  })};
}

async function post(events,{signed=true,type='application/json'}={}) {
  const body=JSON.stringify({events});
  const headers=signed?await signModerationRequest(secret,body,'admin-audit'):{'Content-Type':'application/json'};
  headers['Content-Type']=type;
  return new Request('https://example.test/api/internal/admin-audit',{method:'POST',headers,body});
}

test('audit events are validated strictly',()=>{
  assert.equal(validAuditEvent(event()),true);
  for(const bad of [null,[],{},event({op:'ban'}),event({adminId:'x'}),event({detail:'<b>'}),event({detail:''}),event({gameId:'a b'}),event({id:'x'}),event({at:Date.now()+3600000}),event({at:1}),{...event(),extra:1}])assert.equal(validAuditEvent(bad),false,JSON.stringify(bad));
});

test('only configured administrators are written to the moderation log',async()=>{
  const database=fakeDatabase([{_id:{toString:()=>adminId},username:'Gnarpy'},{_id:{toString:()=>otherId},username:'RandomPlayer'}]);
  const saved=await saveAuditEvents(database,[event(),event({id:'22222222-2222-2222-2222-222222222222',adminId:otherId})]);
  assert.equal(saved,1);
  assert.equal(database.writes.length,1);
  const {filter,update,upsert}=database.writes[0].updateOne;
  assert.deepEqual(filter,{eventId:'11111111-1111-1111-1111-111111111111'});
  assert.equal(upsert,true);
  assert.equal(update.$setOnInsert.actorName,'Gnarpy');
  assert.equal(update.$setOnInsert.action,ADMIN_AUDIT_ACTION);
  assert.equal(update.$setOnInsert.reason,'fly on');
  assert.equal(update.$setOnInsert.targetName,'crossroads');
});

test('the endpoint requires a valid signature and valid events',async()=>{
  const env={MULTIPLAYER_SECRET:secret};
  const database=fakeDatabase([{_id:{toString:()=>adminId},username:'Bob'}]);
  const useDatabase=async(_env,callback)=>callback(database);
  assert.equal((await handleAdminAuditEvents(await post([event()],{signed:false}),env,useDatabase)).status,403);
  assert.equal((await handleAdminAuditEvents(await post([event({op:'nope'})]),env,useDatabase)).status,400);
  assert.equal((await handleAdminAuditEvents(await post([event()],{type:'text/plain'}),env,useDatabase)).status,415);
  assert.equal((await handleAdminAuditEvents(new Request('https://example.test/api/internal/admin-audit'),env,useDatabase)).status,405);
  const response=await handleAdminAuditEvents(await post([event()]),env,useDatabase);
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{ok:true,recorded:1});
});
