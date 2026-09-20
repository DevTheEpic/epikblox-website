import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import R from '@dimforge/rapier3d-compat';
import {Physics} from './physics.js';
import {Combat} from './combat.js';
await R.init();
const q=[0,0,0,1];
const block=(p,s,anchored=true)=>({p,s,q,shape:1,solid:true,anchored,color:'#aaaaaa'});
function arena(tools){
 const map={parts:[block([0,-1,0],[100,2,100]),block([0,1,12],[4,2,2],false)],spawns:[[0,.1,0]],tools};
 const physics=new Physics(R,map),players=new Map(),events=[];
 const combat=new Combat(physics,players,e=>events.push(e),{clock:()=>physics.time});
 const player={id:'one',name:'One',actor:physics.add('one')};combat.add(player);players.set(player.id,player);
 const tick=n=>{for(let i=0;i<n;i++){physics.step();combat.tick();}};
 const equip=slot=>{tick(8);combat.command(player,{op:'equip',slot});};
 return {physics,combat,player,events,tick,equip};
}
test('original maps load into real physics and have safe ground spawns',async()=>{
 for(const [slug,count,tools] of [['doomspire',1169,10],['moon-falling',702,0]]){
  const map=JSON.parse(await readFile(new URL('./maps/'+slug+'.json',import.meta.url)));
  assert.equal(map.parts.length,count);assert.equal(map.tools.length,tools);
  const physics=new Physics(R,map);try{
   const actor=physics.add('test');for(let i=0;i<60;i++)physics.step();
   const p=actor.body.translation();assert(p.y>=0&&p.y<2,'spawn must settle on the base');
   assert(Number.isFinite(p.x)&&Number.isFinite(p.z));
  }finally{physics.dispose();}
 }
});
test('Moon altitude, contact damage and independent regeneration match preserved Lua timers',async()=>{
 const map=JSON.parse(await readFile(new URL('./maps/moon-falling.json',import.meta.url)));
 const physics=new Physics(R,map),players=new Map();const combat=new Combat(physics,players,()=>{});
 try{
  const id=combat.place.moon,start=map.parts[id].p[1];physics.time=40;combat.place.tick();
  assert(Math.abs(physics.parts.bodies.get(id).body.translation().y-(start-400))<.01);
  const player={id:'test',name:'Test',actor:physics.add('test',[0,start-400,0])};combat.add(player);players.set(player.id,player);combat.place.tick();assert.equal(player.dead,true);
  physics.time=200;combat.place.tick();assert.equal(physics.parts.changed.get(id).gone,true);
  physics.time=202;combat.place.tick();assert.equal(physics.parts.changed.get(id).gone,false);
  assert(Math.abs(physics.parts.bodies.get(id).body.translation().y-start)<.01);
  physics.time=220;combat.place.tick();assert(combat.place.spire.every(i=>physics.parts.changed.get(i).gone));
  physics.time=222;combat.place.tick();assert(combat.place.spire.every(i=>!physics.parts.changed.get(i).gone));
 }finally{physics.dispose();}
});
test('tools are restricted per game; timebomb explodes and paintball has its own projectile',()=>{
 const a=arena([1,2,3,4,5,6,7,8,9,10]);try{
  a.equip(5);a.combat.command(a.player,{op:'use',aim:[0,0,1]});assert.equal([...a.combat.projectiles.values()][0].kind,'bomb');
  a.tick(190);assert(a.events.some(e=>e.op==='explosion'));assert(a.events.some(e=>e.op==='bomb-tick'));
  a.equip(6);a.combat.command(a.player,{op:'use',aim:[0,0,1]});assert.equal([...a.combat.projectiles.values()][0].kind,'paintball');
  a.equip(999);assert.equal(a.player.equipped,6);
 }finally{a.physics.dispose();}
 const empty=arena([]);try{empty.equip(1);assert.equal(empty.player.equipped,0);empty.combat.command(empty.player,{op:'use',aim:[0,0,1]});assert.equal(empty.combat.projectiles.size,0);}finally{empty.physics.dispose();}
});
test('building tools synchronize bounded parts, respect anchored ground and clean up',()=>{
 const a=arena([7,8,9,10]);try{
  a.equip(7);a.combat.command(a.player,{op:'use',aim:[0,-.5,.86],target:[0,0,6]});
  assert.equal(a.physics.map.parts.length,14);assert.equal(a.combat.temporary.size,12);
  const snapshot=a.physics.parts.snapshot(true);assert(snapshot.filter(s=>s.definition).length===12);
  const mirror=new Physics(R,{parts:[block([0,-1,0],[100,2,100]),block([0,1,12],[4,2,2],false)],spawns:[[0,.1,0]]},{authoritative:false});
  try{mirror.parts.apply(snapshot);assert.equal(mirror.map.parts.length,14);assert.equal(mirror.parts.colliders.size,14);mirror.parts.reset();assert.equal(mirror.map.parts.length,2);}finally{mirror.dispose();}
  a.equip(8);a.combat.command(a.player,{op:'use',aim:[0,-1,0],target:[0,0,0]});assert(!a.physics.parts.changed.get(0)?.gone);
  const before=a.physics.map.parts.length;a.equip(7);a.combat.command(a.player,{op:'use',aim:[0,0,1],target:[0,0,60000]});assert.equal(a.physics.map.parts.length,before);
  a.physics.time=25;a.combat.tick();assert.equal(a.combat.temporary.size,0);
  assert([...a.physics.parts.changed.values()].filter(s=>s.definition).every(s=>s.gone));
 }finally{a.physics.dispose();}
});
