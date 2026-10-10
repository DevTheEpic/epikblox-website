import assert from 'node:assert/strict';
import test from 'node:test';
import R from '@dimforge/rapier3d-compat';
import {Physics} from './physics.js';
import {Combat} from './combat.js';
await R.init();
const part=(p,s)=>({p,s,q:[0,0,0,1],shape:1,solid:true,anchored:true,color:'#aaa'});
function arena(){
  const physics=new Physics(R,{parts:[part([0,-1,0],[400,2,400]),part([0,12,22],[80,24,2])],spawns:[[0,.1,0]],ladders:[]});
  const players=new Map(),events=[];const combat=new Combat(physics,players,e=>events.push(e),{clock:()=>physics.time});
  const add=(id,p)=>{const player={id,name:id,actor:physics.add(id,p)};combat.add(player);players.set(id,player);return player;};
  const tick=n=>{for(let i=0;i<n;i++){physics.step();combat.tick();}};
  return{physics,players,events,combat,add,tick};
}
test('spawn shield protects for ten seconds after joining and respawning',()=>{
  const a=arena();try{const p=a.add('a',[0,.1,0]);a.tick(599);assert(a.combat.status(p).protected);assert.equal(a.combat.damage(p,55,null),false);a.tick(2);assert.equal(a.combat.status(p).protected,false);assert(a.combat.damage(p,55,null));assert.equal(p.health,45);a.combat.kill(p);a.tick(301);assert(!p.dead);assert(p.protectedUntil-a.combat.time>9.9);}finally{a.physics.dispose();}
});
test('death broadcasts actual movement for breakup and blocks movement and tools until respawn',()=>{
  const a=arena();try {
    const p=a.add('a',[0,.1,0]);a.physics.input(p.actor,{x:1});a.tick(20);
    const velocity={...p.actor.velocity};a.combat.kill(p,null,[3,4,5]);
    const death=a.events.find(e=>e.op==='death');assert.deepEqual(death.v,[velocity.x,velocity.y,velocity.z]);assert.deepEqual(death.impulse,[3,4,5]);
    const position={...p.actor.body.translation()};a.combat.kill(p);assert.equal(a.events.filter(e=>e.op==='death').length,1);
    for(let i=0;i<120;i++){a.physics.input(p.actor,{x:1,z:1,j:true,u:true});a.combat.command(p,{op:'equip',slot:1});a.tick(1);}
    assert.equal(p.equipped,0);assert.deepEqual({...p.actor.body.translation()},position);assert.equal(p.dead,true);
    a.tick(181);assert.equal(p.dead,false);assert.equal(p.actor.collider.isEnabled(),true);
  }finally{a.physics.dispose();}
});
test('superball uses slot 4, two second cooldown, full bounce and five second lifetime',()=>{
  const a=arena();try{const p=a.add('a',[0,.1,0]);a.tick(610);a.combat.command(p,{op:'equip',slot:4});assert.equal(p.equipped,4);a.combat.command(p,{op:'use',aim:[0,0,1]});const ball=[...a.combat.projectiles.values()][0];assert.equal(ball.kind,'superball');assert.equal(Math.hypot(...ball.v),200);assert.equal(ball.life,5);assert.equal(ball.damage,55);assert(/^#[0-9a-f]{6}$/.test(ball.color));a.combat.command(p,{op:'use',aim:[0,0,1]});assert.equal(a.combat.projectiles.size,1);a.tick(10);assert(ball.bounces>0);assert(Math.abs(Math.abs(ball.v[2])-200)<.1);assert.equal(ball.damage,27.5);assert(a.events.some(e=>e.op==='bounce'&&e.sound==='boing'));assert(ball.p[2]<21);a.tick(111);a.combat.command(p,{op:'use',aim:[1,0,0]});assert.equal(a.events.filter(e=>e.op==='projectile').length,2);a.tick(181);assert(!a.combat.projectiles.has(ball.id));}finally{a.physics.dispose();}
});
test('superball damages once, preserves color in snapshots and disappears on map reset',()=>{
  const a=arena();try{const p=a.add('a',[0,.1,0]),target=a.add('b',[-1.75,.1,12]);a.tick(610);a.combat.command(p,{op:'equip',slot:4});a.combat.command(p,{op:'use',aim:[0,0,1]});const ball=[...a.combat.projectiles.values()][0];assert.equal(a.combat.snapshot().projectiles[0].color,ball.color);a.tick(3);assert.equal(target.health,45);assert(ball.spent);a.tick(10);assert(target.health>=45);a.combat.reset();assert.equal(a.combat.projectiles.size,0);}finally{a.physics.dispose();}
});
