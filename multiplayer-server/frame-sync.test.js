import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import R from '@dimforge/rapier3d-compat';
import {Physics} from './physics.js';
import {createFrameSync,samplePosition,PROFILE_VERSION,SAMPLE_DELAY,SAMPLE_DURATION} from './frame-sync.js';
await R.init();

const request={type:'sample',op:'ready',revision:PROFILE_VERSION,view:[0,0,1],eye:[0,5,0]};
function fixture(roll=()=>5){
 let clock=0,keys=0;const sent=[];
 const api=createFrameSync({send:(socket,data)=>sent.push({socket,data}),now:()=>clock,roll,makeKey:()=>String(++keys),position:()=>[9,.04,58.2]});
 const player=(name='Fixture',id=name)=>({id,name,playerId:id,socket:{readyState:1,close(){assert.fail('A sample must not close a socket');}},dead:false,actor:{body:{translation:()=>({x:0,y:0,z:0})}},queue:[{n:2,x:1,z:0}],equipped:2});
 const a=player(),b=player('Another',2);api.register(a);api.register(b);
 return {api,a,b,sent,player,at:time=>clock=time};
}
test('each player gets exactly one 1–10 roll; only 5 qualifies, regardless of name',()=>{
 for(let value=1;value<=10;value++){
  let rolls=0;const f=fixture(()=>{rolls++;return value;});
  for(const player of [f.a,f.b]){assert.equal(f.api.eligible(player),value===5);f.api.register(player);f.api.register(player);}
  assert.equal(rolls,2);f.at(SAMPLE_DELAY);
  assert.equal(f.api.handle(f.a,request),value===5);assert.equal(rolls,2);
 }
});
test('one global private slot, no gameplay mutation, and no second chance after completion',()=>{
 const f=fixture();f.at(SAMPLE_DELAY-1);assert.equal(f.api.handle(f.a,request),false);f.at(SAMPLE_DELAY);
 const before=JSON.stringify({actor:f.a.actor,queue:f.a.queue,equipped:f.a.equipped});
 assert(f.api.handle(f.a,request));const start=f.sent[0];assert.equal(start.socket,f.a.socket);assert.equal(start.data.op,'start');
 assert.equal(f.api.handle(f.b,request),false);assert.equal(f.sent.length,1);
 assert.equal(f.api.handle(f.b,{op:'finish',revision:2,key:start.data.key}),false);
 assert.equal(f.api.handle(f.a,{op:'finish',revision:2,key:'wrong'}),false);
 assert(f.api.handle(f.a,{op:'finish',revision:2,key:start.data.key}));assert.equal(f.sent.at(-1).data.op,'end');
 assert.equal(JSON.stringify({actor:f.a.actor,queue:f.a.queue,equipped:f.a.equipped}),before);
 f.api.register(f.a);f.at(SAMPLE_DELAY+10000);assert.equal(f.api.eligible(f.a),false);assert.equal(f.api.handle(f.a,request),false);
 assert(f.api.handle(f.b,request));assert.equal(f.sent.at(-1).socket,f.b.socket);
});
test('old clients, invalid camera origins and forged dice results cannot start a profile',()=>{
 const f=fixture(()=>1);f.at(SAMPLE_DELAY);
 assert.equal(f.api.handle(f.a,{...request,roll:5,selected:true,name:'Bustus'}),false);assert.equal(f.sent.length,0);
 const g=fixture();g.at(SAMPLE_DELAY);
 for(const data of [{...request,revision:1},{...request,view:[0,0,0]},{...request,eye:[9999,0,0]},{...request,eye:[NaN,0,0]}])assert.equal(g.api.handle(g.a,data),false);
 assert.equal(g.sent.length,0);
});
test('expiry, death, disconnect and socket replacement free the slot without closing players',()=>{
 for(const cause of ['expiry','death','detach','socket']){
  const f=fixture();f.at(SAMPLE_DELAY);assert(f.api.handle(f.a,request));
  if(cause==='expiry')f.at(SAMPLE_DELAY+SAMPLE_DURATION);
  if(cause==='death')f.a.dead=true;
  if(cause==='detach')f.api.detach(f.a,f.a.socket);
  if(cause==='socket')f.a.socket={readyState:1};
  f.api.tick();assert(f.api.handle(f.b,request));assert.equal(f.api.eligible(f.a),false);
 }
});
test('reconnecting keeps the same roll and rejected placements retry without rerolling',()=>{
 let rolls=0;const f=fixture(()=>{rolls++;return 5;});f.at(SAMPLE_DELAY);
 f.a.socket={readyState:1};f.api.register(f.a);assert.equal(rolls,2);assert(f.api.handle(f.a,request));
 const start=f.sent.at(-1).data;assert(f.api.handle(f.a,{op:'skip',revision:2,key:start.key}));
 assert.equal(f.api.eligible(f.a),true);assert.equal(f.api.handle(f.a,request),false);
 f.at(SAMPLE_DELAY+5000);assert(f.api.handle(f.a,request));assert.equal(rolls,2);
});
function arena(wall=true){
 const part=(p,s)=>({p,s,q:[0,0,0,1],solid:true,anchored:true,shape:1,color:'#aaa'});
 const map={parts:[part([0,-1,0],[300,2,300]),...(wall?[part([0,9,55],[20,18,2])]:[])],ladders:[],spawns:[[0,.1,0]]};
 const physics=new Physics(R,map),actor=physics.add('fixture'),room={physics,players:new Map()},player={actor,room};room.players.set('fixture',player);
 for(let i=0;i<30;i++)physics.step();return {physics,player};
}
test('placement uses grounded distant corners, rejects open ground and destroyed cover',()=>{
 const a=arena(),b=arena(false);
 try{
  const at=samplePosition(a.player,[0,0,1],[0,5,0]);assert(at);const distance=Math.hypot(at[0],at[2]);assert(distance>=35&&distance<=100);assert(Math.abs(at[1]-.04)<.1);
  assert.equal(samplePosition(b.player,[0,0,1],[0,5,0]),null);
  a.physics.parts.colliders.delete(1);assert.equal(samplePosition(a.player,[0,0,1],[0,5,0]),null);
 }finally{a.physics.dispose();b.physics.dispose();}
});
test('the shipped Crossroads map has a valid position near its central spawn',async()=>{
 const map=JSON.parse(await readFile(new URL('./map.json',import.meta.url),'utf8')),physics=new Physics(R,map);
 try{
  const actor=physics.add('fixture',map.spawns[0]),room={physics,players:new Map()},player={actor,room};room.players.set('fixture',player);
  for(let i=0;i<30;i++)physics.step();const p=actor.body.translation();assert(samplePosition(player,[0,0,1],[p.x,p.y+4,p.z-14]));
 }finally{physics.dispose();}
});
