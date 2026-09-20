import test from 'node:test';
import assert from 'node:assert/strict';
import R from '@dimforge/rapier3d-compat';
import {Physics} from './physics.js';
import {takeInput,acknowledgeInput} from './input-timeline.js';
await R.init();
for(const direction of [{x:1,z:0},{x:0,z:-1},{x:.70710678,z:.70710678}])test('packet gaps do not drag the player across a large baseplate '+JSON.stringify(direction),()=>{
 const map={parts:[{p:[0,-1,0],s:[4096,2,4096],q:[0,0,0,1],shape:1,solid:true,anchored:true}],spawns:[[0,.04,0]]};
 const client=new Physics(R,structuredClone(map),{authoritative:false}),server=new Physics(R,structuredClone(map));
 try{
  const a=client.add('local'),b=server.add('local'),player={actor:b,queue:[]},history=new Map();let sent=[],maxError=0,lastAck=0,duplicates=0;
  for(let tick=1;tick<=720;tick++){
   const frame={n:tick,...(tick<540?direction:{x:0,z:0}),j:false};client.input(a,frame);client.step();const p=a.body.translation();history.set(tick,[p.x,p.y,p.z]);sent.push(frame);
   if(tick%3===0&&tick%67>4){player.queue.push(...sent);sent=[];}
   server.input(b,takeInput(player,tick*1000/60));server.step();acknowledgeInput(player);
   const snapshot=server.snapshot(b);if(snapshot.ackPosition&&snapshot.ack!==lastAck){const before=history.get(snapshot.ack);maxError=Math.max(maxError,Math.hypot(...snapshot.ackPosition.map((v,k)=>v-before[k])));lastAck=snapshot.ack;}else if(snapshot.ackPosition)duplicates++;
  }
  assert(maxError<.04,'acknowledgements must refer to the simulated frame: '+maxError);assert(duplicates>0);
  player.queue.length=0;const before=b.body.translation();for(let n=0;n<60;n++){server.input(b,takeInput(player,0));server.step();acknowledgeInput(player);}const after=b.body.translation();assert(Math.hypot(after.x-before.x,after.z-before.z)<.001);
 }finally{client.dispose();server.dispose();}
});
