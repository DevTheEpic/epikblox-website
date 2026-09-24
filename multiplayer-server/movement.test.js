import test from 'node:test';
import assert from 'node:assert/strict';
import R from '@dimforge/rapier3d-compat';
import {Physics,WALK_SPEED} from './physics.js';
await R.init();
const part=(p,s,q=[0,0,0,1],extra={})=>({p,s,q,shape:1,solid:true,anchored:true,color:'#aaa',...extra});
for(const degrees of [0,20,30,45,60])for(const [x,z] of [[0,1],[Math.SQRT1_2,Math.SQRT1_2]])test(`constant uphill pace on ${degrees} degrees, direction ${x},${z}`,()=>{
 const angle=degrees*Math.PI/180;
 const physics=new Physics(R,{parts:[part([0,50,0],[100,2,250],[Math.sin(-angle/2),0,0,Math.cos(angle/2)])],spawns:[[0,50+1/Math.cos(angle)+3,0]]});
 try {
  const a=physics.add('walker');for(let i=0;i<60;i++)physics.step();
  const start=a.body.translation();physics.input(a,{x,z});
  for(let i=0;i<60;i++)physics.step();
  const end=a.body.translation(),distance=Math.hypot(end.x-start.x,end.z-start.z);
  assert.ok(Math.abs(distance-WALK_SPEED)<.12,`walked ${distance} studs in one second; expected ${WALK_SPEED}`);
  assert.ok(a.grounded);
  physics.input(a,{j:true});physics.step();assert.ok(a.vy>30,'jump still leaves the slope');
 }finally{physics.dispose();}
});
for(const degrees of [20,30,40,45,59,60])test(`walk up a ${degrees} degree incline`,()=>{
 const angle=degrees*Math.PI/180;
 const physics=new Physics(R,{parts:[part([0,-1,0],[100,2,100]),part([0,10*Math.sin(angle),0],[12,1,20],[Math.sin(-angle/2),0,0,Math.cos(angle/2)])],spawns:[[0,.1,-14]]});
 try{
  const a=physics.add('a');for(let i=0;i<30;i++)physics.step();
  physics.input(a,{z:1});let maxY=0;for(let i=0;i<250;i++){physics.step();maxY=Math.max(maxY,a.body.translation().y);}
  const p=a.body.translation();assert(p.z>5,JSON.stringify({degrees,...p,state:a.state}));assert(maxY>15*Math.sin(angle),JSON.stringify({maxY,...p}));
 }finally{physics.dispose();}
});
test('unlisted ladder rungs climb and destroyed rungs no longer climb',()=>{
 const parts=[part([0,-1,0],[100,2,100])];
 for(let y=1;y<=19;y+=2)parts.push(part([0,y,0],[4,.5,.6],[0,0,0,1],{group:'Tower/Ladder',name:'Rung'}));
 const physics=new Physics(R,{parts,spawns:[[0,.1,-1.4]]});
 try{const a=physics.add('a');for(let i=0;i<20;i++)physics.step();physics.input(a,{z:1});for(let i=0;i<90;i++)physics.step();assert(a.body.translation().y>10,JSON.stringify(a.body.translation()));
 for(let id=1;id<parts.length;id++)physics.parts.hide(id);physics.place(a,[0,.1,-1.4]);for(let i=0;i<60;i++)physics.step();assert(a.body.translation().y<1);assert.equal(a.climbing,false);}
 finally{physics.dispose();}
});

test('rotated unnamed rung ladders climb; walking into a solid wall does not',()=>{
 const angle=Math.PI/4,q=[0,Math.sin(angle/2),0,Math.cos(angle/2)],parts=[part([0,-1,0],[100,2,100])];
 for(let y=1;y<=19;y+=2)parts.push(part([0,y,0],[4,.5,.6],q));
 const physics=new Physics(R,{parts,spawns:[[-1.05,.1,-1.05]]});try{
  const a=physics.add('a');for(let i=0;i<20;i++)physics.step();physics.input(a,{x:.7071,z:.7071});for(let i=0;i<90;i++)physics.step();assert(a.body.translation().y>10);
 }finally{physics.dispose();}
 const wall=new Physics(R,{parts:[part([0,-1,0],[100,2,100]),part([0,10,0],[20,20,1])],spawns:[[0,.1,-2]]});try{
  const a=wall.add('a');wall.input(a,{z:1});for(let i=0;i<120;i++)wall.step();assert(a.body.translation().y<1);assert(a.body.translation().z<0);
 }finally{wall.dispose();}
});
