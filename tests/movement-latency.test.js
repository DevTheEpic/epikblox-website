import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setImmediate as flush} from 'node:timers/promises';
import vm from 'node:vm';
import * as T from 'three';
import R from '@dimforge/rapier3d-compat';
import {Physics,STEP} from '../multiplayer-server/physics.js';
import {takeInput,acknowledgeInput,catchUpInputs} from '../multiplayer-server/input-timeline.js';
import {createGameConnection} from '../epikblox-blank/public/game-connection.js';
import {createEquipmentPrediction} from '../epikblox-blank/public/equipment-prediction.js';
await R.init();
const map={parts:[{p:[0,-1,0],s:[4096,2,4096],q:[0,0,0,1],shape:1,solid:true,anchored:true}],spawns:[[0,.04,0]]};

// Run the actual browser fixed-step block with Rapier; replacing it with a test
// simulation would miss the acknowledgement gate that caused the frozen avatar.
const source=await readFile(new URL('../epikblox-blank/public/game.js',import.meta.url),'utf8');
const start=source.indexOf('    while(remaining>=STEP) {'),end=source.indexOf('\n    if(joined&&',start);
assert.ok(start>0&&end>start);
const localStep=new vm.Script(source.slice(start,end));
function localContext(physics){
 const mine=physics.add('local');
 return vm.createContext({T,physics,mine,body:mine.body,STEP,remaining:0,sequence:0,lastAcknowledged:0,
  joined:true,accountPaused:false,menuOpen:false,oldPosition:new T.Vector3(),oldRotation:new T.Quaternion(),
  direction:new T.Vector3(1,0,0),mobile:{takeJump:()=>false},jumpRequested:false,
  inFirstPerson:()=>false,classicCamera:null,adminPanel:null,angle:0,local:{dead:false,dancePlayback:{cancel(){}}},
  pending:[],history:new Map(),playSound(){}});
}

test('the actual game loop keeps walking and lands after a jump with over two seconds of unacknowledged input',()=>{
 const physics=new Physics(R,structuredClone(map),{authoritative:false});
 try{
  const context=localContext(physics);let height=0;
  for(let tick=1;tick<=360;tick++){
   context.remaining=STEP;context.jumpRequested=tick===115;localStep.runInContext(context);
   height=Math.max(height,context.body.translation().y);
  }
  assert.equal(context.sequence,360,'every local input must be simulated, even beyond 120 outstanding frames');
  assert.ok(context.body.translation().x>90,'walking must keep moving the body');
  assert.ok(height>3,'the jump must leave the ground');
  assert.ok(context.body.translation().y<.1,'gravity must complete the jump instead of freezing it in midair');
 }finally{physics.dispose();}
});

test('MENU suppresses all controls while gravity and multiplayer input acknowledgements continue',()=>{
 const physics=new Physics(R,structuredClone(map),{authoritative:false});
 try{
  const context=localContext(physics);physics.place(context.mine,[0,15,0]);context.menuOpen=true;context.jumpRequested=true;context.mobile.takeJump=()=>true;context.adminPanel={keys:{up:true,down:true}};
  for(let tick=0;tick<180;tick++){context.remaining=STEP;localStep.runInContext(context);}
  assert.equal(context.sequence,180);assert.equal(context.pending.length,180);
  assert(context.pending.every(p=>p.x===0&&p.z===0&&p.j===false&&p.u===false&&p.d===false));
  assert(context.body.translation().y<.1,'opening MENU in the air must still allow the character to land');
  assert(Math.abs(context.body.translation().x)<.1,'held movement inputs must not move through MENU');
  context.menuOpen=false;context.mobile.takeJump=()=>false;context.adminPanel=null;
  for(let tick=0;tick<60;tick++){context.remaining=STEP;localStep.runInContext(context);}
  assert(context.body.translation().x>12,'movement resumes immediately after closing MENU');
 }finally{physics.dispose();}
});

test('continuous 3.5-second HTTPS round trips carry all movement and tools without a growing backlog or position resets',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const clientPhysics=new Physics(R,structuredClone(map),{authoritative:false}),serverPhysics=new Physics(R,structuredClone(map));
 const context=localContext(clientPhysics),actor=serverPhysics.add('local'),player={actor,queue:[],inputGraceMs:10000};
 let tick=0,ack=0,maxQueue=0,maxAhead=0,maxError=0,toolSeen=false;const wire=[],received=[];
 const connection=createGameConnection('wss://unused',{httpOnly:true,fetcher:async(_,options)=>{
  const body=JSON.parse(options.body);
  assert.ok(Buffer.byteLength(options.body)<=32768,'the entire request fits the relay limit');
  if(body.join)return Response.json({id:'a'.repeat(43),messages:[JSON.stringify({type:'welcome',inputBatchSize:32})]});
  if(body.close)return Response.json({});
  assert.ok(body.messages.length<=24);
  for(const raw of body.messages)assert.ok(Buffer.byteLength(raw)<=4096);
  return new Promise(resolve=>wire.push({at:tick+210,body,resolve}));
 }});
 connection.onopen=()=>connection.send(JSON.stringify({type:'join'}));
 connection.onerror=error=>assert.fail(error.message);
 connection.onmessage=event=>{const message=JSON.parse(event.data);if(message.type==='world'){ack=message.ack;context.lastAcknowledged=ack;}};
 try{
  await flush();t.mock.timers.tick(0);await flush();
  for(tick=1;tick<=1500;tick++){
   context.direction.set(Math.sin(tick/85),0,Math.cos(tick/85));context.angle=tick/100;context.inFirstPerson=()=>true;
   context.remaining=STEP;context.jumpRequested=tick%137===1;localStep.runInContext(context);
   if(tick%3===0)while(context.pending.length)connection.send(JSON.stringify({type:'input',revision:0,frames:context.pending.splice(0,6)}));
   if(tick===230)connection.send(JSON.stringify({type:'tool',op:'equip',slot:1}));
   for(const request of wire.filter(r=>r.at<=tick)){
    wire.splice(wire.indexOf(request),1);
    for(const raw of request.body.messages){
     const message=JSON.parse(raw);
     if(message.type==='input'){
      assert.ok(message.frames.length<=32);player.queue.push(...message.frames);received.push(...message.frames.map(f=>f.n));
     }else if(message.type==='tool')toolSeen=true;
    }
    request.resolve(Response.json({messages:[JSON.stringify({type:'world',ack:actor.ack})]}));
   }
   maxQueue=Math.max(maxQueue,player.queue.length);
   serverPhysics.input(actor,takeInput(player,tick*1000/60));serverPhysics.step();acknowledgeInput(player);catchUpInputs(player,serverPhysics,tick*1000/60);
   if(actor.ackPosition){const p=context.history.get(actor.ack);assert.ok(p,'acknowledged input remains available for reconciliation');maxError=Math.max(maxError,Math.hypot(p.x-actor.ackPosition[0],p.y-actor.ackPosition[1],p.z-actor.ackPosition[2]));}
   maxAhead=Math.max(maxAhead,context.sequence-ack);
   t.mock.timers.tick(17);await flush();
  }
  assert.equal(context.sequence,1500);assert.equal(connection.readyState,1);assert.equal(actor.revision,0);
  assert.ok(maxError<.01,'client and server must agree on every acknowledged position: '+maxError);
  assert.ok(actor.ack>1100,'the connection must sustain the full input rate');
  assert.ok(maxQueue<=215,'one poll must drain the accumulated movement');
  assert.ok(maxAhead<900,'delay must stay bounded across repeated round trips');
  assert.ok(toolSeen,'tool commands cannot stay trapped behind movement');
  assert.deepEqual(received,Array.from({length:received.length},(_,i)=>i+1),'no missing or duplicated steps');
 }finally{connection.close();clientPhysics.dispose();serverPhysics.dispose();}
});

test('equipment appears immediately, ignores stale snapshots, and settles to accepted or rejected server selections',()=>{
 const prediction=createEquipmentPrediction(),sent=[];const send=request=>{sent.push(request);return true;};
 assert.ok(prediction.select(1,send));assert.equal(prediction.status({equipped:0,equipSeq:0}).equipped,1);
 assert.ok(prediction.select(2,send));assert.equal(prediction.status({equipped:1,equipSeq:1}).equipped,2);
 assert.equal(prediction.status({equipped:1,equipSeq:2}).equipped,1,'a rejected selection restores the allowed tool');
 prediction.select(3,send);assert.equal(prediction.status({equipped:3,equipSeq:3}).equipped,3);
 assert.equal(prediction.select(4,()=>false),false);assert.equal(prediction.status({equipped:3,equipSeq:3}).equipped,3);
 prediction.select(5,send);assert.equal(prediction.status({equipped:0,equipSeq:3,dead:true}).equipped,0);
 prediction.select(1,send);assert.equal(prediction.status({equipped:0,equipSeq:3,accountPaused:true}).equipped,0);
 prediction.reset();prediction.select(1,send);assert.equal(sent.at(-1).equipSeq,1);
 assert.equal(prediction.status({equipped:0}).equipped,0,'an older server remains usable during deployment');
});

test('packed input respects byte limits and preserves revision, equip and use ordering',async t=>{
 let release,ready;const started=new Promise(resolve=>ready=resolve),sent=[];
 const connection=createGameConnection('wss://unused',{httpOnly:true,fetcher:async(_,options)=>{
  const body=JSON.parse(options.body);assert.ok(Buffer.byteLength(options.body)<=32768);
  if(body.join)return Response.json({id:'a'.repeat(43),messages:[JSON.stringify({type:'welcome',inputBatchSize:32})]});
  if(body.close)return Response.json({});
  if(body.sequence===1){ready();await new Promise(resolve=>release=resolve);}
  for(const raw of body.messages){assert.ok(Buffer.byteLength(raw)<=4096);sent.push(JSON.parse(raw));}
  return Response.json({messages:[]});
 }});t.after(()=>connection.close());connection.onopen=()=>connection.send(JSON.stringify({type:'join'}));await started;
 const expected=[];
 for(let n=1;n<=360;n++){
  const revision=n<181?0:1,frame={n,x:0.1234567890123456,z:-0.9876543210987654,j:false,lookYaw:1.2345678901234567,u:false,d:false};
  connection.send(JSON.stringify({type:'input',revision,frames:[frame]}));expected.push(['input',revision,n]);
  if(n===150){connection.send(JSON.stringify({type:'tool',op:'equip',slot:2}));connection.send(JSON.stringify({type:'tool',op:'use'}));expected.push(['equip'],['use']);}
 }
 release();
 for(let i=0;i<100&&sent.flatMap(m=>m.frames||[]).length<360;i++)await new Promise(resolve=>setTimeout(resolve,5));
 assert.deepEqual(sent.flatMap(m=>m.type==='input'?m.frames.map(f=>['input',m.revision,f.n]):[[m.op]]),expected);
});
