import test from 'node:test';
import assert from 'node:assert/strict';
import R from '@dimforge/rapier3d-compat';
import {Physics} from '../multiplayer-server/physics.js';
import {takeInput,acknowledgeInput,catchUpInputs,resetInputTimeline} from '../multiplayer-server/input-timeline.js';
await R.init();
const map={parts:[{p:[0,-1,0],s:[4096,2,4096],q:[0,0,0,1],shape:1,solid:true,anchored:true}],spawns:[[0,.04,0]]};
test('repeated two-second delivery gaps catch up without dropped input, speed changes or revision snaps',()=>{
 const client=new Physics(R,structuredClone(map),{authoritative:false}),server=new Physics(R,structuredClone(map));
 try{
  const a=client.add('local'),b=server.add('local'),player={actor:b,queue:[]},history=new Map();let outbound=[],n=0,ack=0,maxError=0,maxQueue=0;
  for(let tick=0;tick<1200;tick++){
   // The real client predicts at most two seconds ahead of acknowledgements.
   if(n-ack<120){const input={n:++n,x:Math.sin(n/85),z:Math.cos(n/85),j:n%137===1};client.input(a,input);client.step();history.set(n,client.snapshot(a).p);outbound.push(input);}
   if(tick%240>=115&&tick%3===0){player.queue.push(...outbound);outbound=[];}
   maxQueue=Math.max(maxQueue,player.queue.length);
   server.input(b,takeInput(player,tick*1000/60));server.step();acknowledgeInput(player);catchUpInputs(player,server,tick*1000/60);
   const state=server.snapshot(b);ack=state.ack;
   if(state.ackPosition){const expected=history.get(ack);maxError=Math.max(maxError,Math.hypot(...expected.map((v,i)=>v-state.ackPosition[i])));}
  }
  assert.ok(maxError<.01,'same input must produce the same movement: '+maxError);assert.equal(b.revision,0);assert.ok(player.queue.length<=3);assert.ok(maxQueue<=120);assert.ok(n>1000,'catch-up must restore normal input flow');
 }finally{client.dispose();server.dispose();}
});
test('catch-up cannot simulate more movement time than the sender has earned',()=>{
 const physics=new Physics(R,structuredClone(map));try{const actor=physics.add('fast'),player={actor,queue:[]};let n=0;
  for(let tick=0;tick<600;tick++){for(let i=0;i<3;i++)player.queue.push({n:++n,x:1,z:0,j:false});physics.input(actor,takeInput(player,tick*1000/60));physics.step();acknowledgeInput(player);catchUpInputs(player,physics,tick*1000/60);}
  assert.ok(actor.ack<=601);assert.ok(actor.body.translation().x<=160.3);
 }finally{physics.dispose();}
});
test('a respawn discards queued motion from the previous character and reconnect clears gap state',()=>{
 const physics=new Physics(R,structuredClone(map));try{const actor=physics.add('local'),player={actor,queue:[]};physics.input(actor,takeInput(player,0));
  player.queue.push({n:1,x:1,z:0,j:true});physics.place(actor,[50,.04,0]);actor.revision++;
  physics.input(actor,takeInput(player,16));physics.step();acknowledgeInput(player);
  assert.equal(player.queue.length,0);assert.equal(actor.ack,0);assert.equal(actor.body.translation().x,50);
  player.inputGapAdvanced=true;player.lastFrameAt=-10000;resetInputTimeline(player,1000);player.queue.push({n:2,x:1,z:0,j:false});physics.input(actor,takeInput(player,1001));physics.step();acknowledgeInput(player);assert.equal(actor.revision,1);assert.equal(actor.ack,2);
 }finally{physics.dispose();}
});
