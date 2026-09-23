import test from 'node:test';
import assert from 'node:assert/strict';
import {Combat} from './combat.js';
import {badgeFor} from '../epikblox-blank/public/player-badges.js';
import {EPIKCOLA_SLOT as SLOT,canUseEpikCola} from '../epikblox-blank/public/epikcola-config.js';

function arena(name='Vizarrd',tools=[]){
  const physics={map:{parts:[],gameId:'fencing',tools},time:0,events:[],
    parts:{changed:new Map(),hide(){},restoreIds(){},setKinematic(){},reset(){},snapshot:()=>[]},
    setDead(){},place(){},spawn:()=>[0,0,0]};
  const player={id:'p',name,actor:{revision:0,yaw:0,body:{translation:()=>({x:0,y:0,z:0}),rotation:()=>({x:0,y:0,z:0,w:1})}}};
  const players=new Map(),combat=new Combat(physics,players,()=>{},{clock:()=>physics.time});
  combat.add(player);players.set(player.id,player);player.hurtAt=Infinity;
  const send=data=>combat.command(player,data);
  const tick=seconds=>{for(let i=0;i<Math.ceil(seconds*60);i++){physics.time+=1/60;combat.tick();}};
  const start=()=>{send({op:'equip',slot:SLOT});send({op:'cola'});};
  return {physics,player,combat,send,tick,start};
}

test('EpikCola eligibility follows every badge, including badge holders without a radio',()=>{
  for(const name of ['Gnarpy','Bob','Bustus','ClassicIsBetter','Vizarrd','Fox','Kodi','BigManJones','  VIZARRD  ','Visitor','Bob2','',null,123]){
    assert.equal(canUseEpikCola(name),Boolean(badgeFor(name)),String(name));
    const a=arena(name);a.send({op:'equip',slot:SLOT});
    assert.equal(a.player.equipped,canUseEpikCola(name)?SLOT:0,String(name));
    assert.equal(a.combat.status(a.player).epikColaAllowed,canUseEpikCola(name));
  }
});

test('a drink heals exactly five health gradually over three seconds',()=>{
  const a=arena();a.player.health=50;a.start();const n=a.combat.status(a.player).epikCola.n;
  assert.equal(a.player.health,50);a.tick(1);
  assert(a.player.health>51.5&&a.player.health<51.8);
  assert.equal(a.combat.status(a.player).epikCola.n,n);
  a.tick(2.1);assert(Math.abs(a.player.health-55)<1e-8);
  assert.equal(a.combat.status(a.player).epikCola,undefined);
});

test('forged slots and client health cannot grant or stack healing',()=>{
  const denied=arena('Visitor',[SLOT]);denied.player.health=20;denied.start();assert.equal(denied.player.equipped,0);
  denied.player.equipped=SLOT;denied.send({op:'cola',health:100,amount:100});denied.tick(1);
  assert.equal(denied.player.health,20);assert.equal(denied.player.equipped,0);
  const a=arena();a.player.health=20;a.start();const n=a.combat.status(a.player).epikCola.n;
  for(let i=0;i<90;i++){a.send({op:'cola',health:100,amount:100});a.tick(1/60);}
  assert.equal(a.combat.status(a.player).epikCola.n,n);assert(Math.abs(a.player.health-22.5)<1e-8);
  a.tick(1.6);assert(Math.abs(a.player.health-25)<1e-8);
});

test('putting away the cola cancels the sip without clearing its cooldown',()=>{
  const a=arena();a.player.health=40;a.start();a.tick(1);a.send({op:'equip',slot:0});const health=a.player.health;
  a.tick(.2);a.send({op:'equip',slot:SLOT});a.send({op:'cola'});
  assert.equal(a.combat.status(a.player).epikCola,undefined);a.tick(2.1);assert.equal(a.player.health,health);
  a.send({op:'cola'});assert(a.combat.status(a.player).epikCola);a.tick(1);assert(a.player.health>health);
});

test('death, pause and losing badge eligibility stop healing',()=>{
  for(const cancel of [a=>a.combat.kill(a.player),a=>{a.player.accountPaused=true;},a=>{a.player.name='Visitor';}]){
    const a=arena();a.player.health=40;a.start();a.tick(.5);cancel(a);const health=a.player.health;
    a.tick(1);a.send({op:'cola'});assert.equal(a.player.health,health);assert.equal(a.combat.status(a.player).epikCola,undefined);
  }
});

test('healing respects normal and armor health caps, and a new sip gets a new animation',()=>{
  for(const maximum of [100,200]){
    const a=arena();a.player.maxHealth=maximum;a.player.health=maximum-1;a.start();const first=a.combat.status(a.player).epikCola.n;
    a.tick(3.1);assert.equal(a.player.health,maximum);a.send({op:'cola'});assert(a.combat.status(a.player).epikCola.n>first);
    a.tick(1);assert.equal(a.player.health,maximum);
  }
});

test('cola requires being held and does not launch a weapon',()=>{
  const a=arena();a.player.health=30;a.send({op:'cola'});assert.equal(a.combat.status(a.player).epikCola,undefined);
  a.start();a.send({op:'use',aim:[0,0,1]});assert.equal(a.combat.projectiles.size,0);
});
