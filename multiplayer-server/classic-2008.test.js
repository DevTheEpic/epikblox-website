import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import R from '@dimforge/rapier3d-compat';
import {Physics} from './physics.js';
import {Combat} from './combat.js';
await R.init();
async function game(slug){
 const map=JSON.parse(await readFile(new URL('./maps/'+slug+'.json',import.meta.url)));
 const physics=new Physics(R,map),players=new Map(),combat=new Combat(physics,players,()=>{}, {clock:()=>physics.time});
 const player={id:'test',name:'Test',actor:physics.add('test')};combat.add(player);players.set(player.id,player);
 return {physics,combat,map,player,place:combat.place.classic};
}
test('all three archived games have usable original spawn pads',async()=>{
 for(const slug of ['fencing','midnight-sword-fight','speeding-wall']){
  const {physics,map,player}=await game(slug);try{
   for(const spawn of map.spawns){physics.place(player.actor,spawn);for(let i=0;i<120;i++)physics.step();const p=player.actor.body.translation();assert(p.y>-5&&Number.isFinite(p.x),slug+': '+JSON.stringify(p));assert(player.actor.grounded,slug+' spawn not grounded');}
  }finally{physics.dispose();}
 }
});
test('Midnight bridge disappears after one second, restores after two; pads heal and recharge',async()=>{
 const {physics,map,player,place}=await game('midnight-sword-fight');try{
  const bridge=map.parts.findIndex(p=>p.behavior==='disappearing'),b=map.parts[bridge];assert(bridge>=0);
  physics.place(player.actor,[b.p[0],b.p[1]+b.s[1]/2+.04,b.p[2]]);physics.time=1;place.tick();
  physics.time=1.9;place.tick();assert(!physics.parts.changed.get(bridge)?.gone);
  physics.time=2.1;place.tick();assert.equal(physics.parts.changed.get(bridge).gone,true);
  physics.place(player.actor,map.spawns[0]);physics.time=4.2;place.tick();assert.equal(physics.parts.changed.get(bridge).gone,false);
  const pad=map.parts.findIndex(p=>p.behavior==='heal-pad'),p=map.parts[pad];assert(pad>=0);
  physics.place(player.actor,[p.p[0],p.p[1]+p.s[1]/2,p.p[2]]);player.health=10;physics.time=5;place.tick();assert.equal(player.health,100);
  player.health=20;physics.time=6;place.tick();assert.equal(player.health,20);
  physics.place(player.actor,map.spawns[0]);physics.time=30;place.tick();assert.equal(physics.parts.changed.get(pad).color,p.color);
 }finally{physics.dispose();}
});
test('Fencing protects spectators and applies the original preparation pad health',async()=>{
 const {physics,map,player,place}=await game('fencing');try{
  assert.equal(place.canDamage(player),false);
  const zone=place.zones[0];physics.place(player.actor,[zone.p[0],zone.p[1]+1,zone.p[2]]);assert.equal(place.canDamage(player),true);
  const pad=map.parts.find(p=>p.behavior==='fencing-pad');physics.place(player.actor,[pad.p[0],pad.p[1]+pad.s[1]/2,pad.p[2]]);physics.time=1;place.tick();assert.equal(player.maxHealth,200);assert.equal(player.health,199);
 }finally{physics.dispose();}
});
test('Speeding Wall waits for its button, starts after three seconds, crushes and regenerates',async()=>{
 const {physics,map,player,place}=await game('speeding-wall');try{
  physics.time=10;place.tick();assert.equal(place.wallStart,null);
  const button=map.parts.find(p=>p.behavior==='wall-button');physics.place(player.actor,[button.p[0],button.p[1]+button.s[1]/2,button.p[2]]);physics.time=11;place.tick();assert.equal(place.wallStart,14);
  physics.time=13;place.tick();assert(!physics.parts.bodies.has(place.wall.id));
  const expectedX=place.wall.p[0]-90;physics.place(player.actor,[expectedX,place.wall.p[1],place.wall.p[2]]);physics.time=15;place.tick();assert.equal(player.dead,true);assert(Math.abs(physics.parts.bodies.get(place.wall.id).body.translation().x-expectedX)<.01);
  physics.time=24;place.tick();physics.time=28;place.tick();assert.equal(place.wallStart,null);assert(!physics.parts.bodies.has(place.wall.id));
 }finally{physics.dispose();}
});
