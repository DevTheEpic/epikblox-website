import test from 'node:test';
import assert from 'node:assert/strict';
import R from '@dimforge/rapier3d-compat';
import {Physics} from '../multiplayer-server/physics.js';
import {Physics as ClientPhysics} from '../epikblox-blank/public/physics.js';
import {takeInput,acknowledgeInput} from '../multiplayer-server/input-timeline.js';
await R.init();
const part=(p,s)=>({p,s,q:[0,0,0,1],shape:1,solid:true,anchored:true,color:'#aaa'});
const map=z=>({parts:[part([0,-1,0],[100,2,100]),part([0,1.5,0],[4,3,4])],spawns:[[-5,.1,z]]});

for(const Model of [Physics,ClientPhysics])for(const [z,dz] of [[-3,.1],[-2.7,0],[-2.4,-.1],[-2,-.3],[0,.6],[0,0]])test(`${Model===Physics?'server':'client'} lands after glancing off a brick at ${z},${dz}`,()=>{
 const physics=new Model(R,map(z));try{
  const actor=physics.add('walker');for(let i=0;i<20;i++)physics.step();physics.input(actor,{x:1,z:dz});
  let height=0;for(let i=0;i<120;i++){physics.step();height=Math.max(height,actor.body.translation().y);}
  const p=actor.body.translation();assert.ok(p.x>5);assert.ok(p.y<.1,JSON.stringify(p));assert.equal(actor.stepTarget,null);assert.equal(actor.grounded,true);
  if(z===0&&dz===0)assert.ok(height>2.9,'a normal approach still steps onto the brick');
 }finally{physics.dispose();}
});

test('removing the brick during a step cancels the upward movement',()=>{
 const physics=new Physics(R,map(0));try{
  const a=physics.add('walker');for(let i=0;i<20;i++)physics.step();physics.input(a,{x:1});
  for(let i=0;i<60&&!a.stepTarget;i++)physics.step();assert.ok(a.stepTarget);
  physics.parts.hide(1);for(let i=0;i<45;i++)physics.step();
  assert.equal(a.stepTarget,null);assert.ok(a.body.translation().y<.1);
 }finally{physics.dispose();}
});

for(const [z,dz] of [[-3,.1],[-2.7,0],[-2,0],[0,0]])test(`client and server agree through angled brick movement and packet gaps at ${z},${dz}`,()=>{
 const client=new ClientPhysics(R,map(z),{authoritative:false}),server=new Physics(R,map(z));try{
  const a=client.add('local'),b=server.add('local'),player={actor:b,queue:[]},history=new Map();
  for(let i=0;i<20;i++){client.step();server.step();}
  let sent=[],maxError=0,lastAck=0;
  for(let tick=1;tick<=180;tick++){
   const frame={n:tick,x:1,z:dz};client.input(a,frame);client.step();history.set(tick,client.snapshot(a).p);sent.push(frame);
   if(tick%3===0&&tick%67>4){player.queue.push(...sent);sent=[];}
   server.input(b,takeInput(player));server.step();acknowledgeInput(player);
   const snapshot=server.snapshot(b);
   if(snapshot.ackPosition&&snapshot.ack!==lastAck){maxError=Math.max(maxError,Math.hypot(...snapshot.ackPosition.map((v,k)=>v-history.get(snapshot.ack)[k])));lastAck=snapshot.ack;}
  }
  assert.ok(maxError<.05,'server correction distance: '+maxError);
 }finally{client.dispose();server.dispose();}
});
