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

test('R6 contact damage is server-owned, respects cooldown, cover and unequipping',()=>{
  const a=arena();
  try{
    const attacker=a.add('a',[0,.05,0]),victim=a.add('b',[-1.7,.05,3.4]);
    a.tick(610);
    assert.equal(victim.actor.colliders.length,7);
    const names=victim.actor.colliders.slice(1).map(c=>c.userData.limb);
    assert.equal(new Set(names).size,6);
    a.combat.command(attacker,{op:'equip',slot:2});a.tick(4);
    assert.equal(victim.health,95);
    a.tick(10);assert.equal(victim.health,95);
    a.tick(21);assert.equal(victim.health,90);
    a.combat.command(attacker,{op:'equip',slot:0});a.tick(32);assert.equal(victim.health,90);
    a.physics.place(attacker.actor,[0,.05,18]);a.physics.place(victim.actor,[-1.7,.05,23.8]);
    a.combat.command(attacker,{op:'equip',slot:2});a.tick(30);assert.equal(victim.health,90);
    a.combat.kill(victim);assert(victim.actor.colliders.every(c=>!c.isEnabled()));
  }finally{a.physics.dispose();}
});
test('off-centre pushes rotate loose parts, heavy walls resist, rockets reach a long part at its end',()=>{
  const loose=(p,s)=>({...part(p,s),anchored:false,loose:true});
  const physics=new Physics(R,{parts:[part([0,-1,0],[200,2,200]),loose([0,3,0],[12,1,1]),loose([0,9,20],[64,12,8])],spawns:[[0,2,0]],studioDynamics:true});
  try{
    const w=physics.parts;
    w.push(1,0,1,{x:5,y:3,z:0});w.push(2,0,1,{x:27,y:9,z:20});w.push(0,0,1);
    const small=w.bodies.get(1).body,heavy=w.bodies.get(2).body;
    assert(Math.abs(small.angvel().y)>.05);assert(small.linvel().z>heavy.linvel().z*15);
    assert(!w.bodies.has(0));
    const vy=heavy.linvel().y;w.blast([31,10,24],6);assert(heavy.linvel().y>vy);assert(!w.bodies.has(0));
  }finally{physics.dispose();}
});
