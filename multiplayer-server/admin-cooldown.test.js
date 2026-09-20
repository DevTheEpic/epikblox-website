import assert from 'node:assert/strict';
import test from 'node:test';
import R from '@dimforge/rapier3d-compat';
import {Combat} from './combat.js';
import {Physics} from './physics.js';

await R.init();
const use={op:'use',aim:[0,0,1]};
const delays=[[1,3],[3,0.25],[4,2],[5,6],[6,0.5]];

function arena(name,scale) {
  const physics=new Physics(R,{
    gameId:'doomspire',tools:[1,2,3,4,5,6,7,8,9,10],ladders:[],spawns:[[0,0.1,0]],
    parts:[{p:[0,-1,0],s:[400,2,400],q:[0,0,0,1],solid:true,anchored:true,shape:1,color:'#aaa'}]
  });
  const players=new Map(),events=[];
  const combat=new Combat(physics,players,event=>events.push(event),{clock:()=>physics.time});
  const player={id:'one',name,actor:physics.add('one')};
  if(scale!==undefined)player.cooldownScale=scale;
  players.set(player.id,player);
  combat.add(player);
  return {
    physics,combat,player,
    at:time=>{physics.time=time;combat.time=time;},
    shots:()=>events.filter(event=>event.op==='projectile'),
    equip:slot=>combat.command(player,{op:'equip',slot})
  };
}

test('a cooldown multiplier speeds up and slows down every projectile weapon',()=>{
  for(const scale of [0.5,2,10]) {
    for(const [slot,delay] of delays) {
      const a=arena('Fixture',scale),expected=Math.max(0.05,delay*scale);
      try {
        a.equip(slot);
        a.combat.command(a.player,use);
        assert.equal(a.shots().length,1);
        a.at(expected-0.001);a.combat.command(a.player,use);
        assert.equal(a.shots().length,1,'slot '+slot+' at '+scale+'x fired early');
        a.at(expected);a.combat.command(a.player,use);
        assert.equal(a.shots().length,2,'slot '+slot+' at '+scale+'x did not fire on time');
      } finally {a.physics.dispose();}
    }
  }
});

test('administrator account names keep the normal cooldown when no multiplier was set',()=>{
  for(const name of ['Gnarpy','Bustus','Bob']) {
    const a=arena(name);
    try {
      a.equip(1);
      a.combat.command(a.player,use);
      a.at(2.999);a.combat.command(a.player,use);
      assert.equal(a.shots().length,1,name);
      a.at(3);a.combat.command(a.player,use);
      assert.equal(a.shots().length,2,name);
    } finally {a.physics.dispose();}
  }
});

test('even the smallest multiplier cannot fire twice in one frame',()=>{
  for(const scale of [0.1,0.0001,-5,NaN]) {
    const a=arena('Fixture',scale);
    try {
      a.equip(1);
      for(let i=0;i<100;i++)a.combat.command(a.player,use);
      assert.equal(a.shots().length,1,String(scale));
      assert.ok(a.combat.status(a.player).reload>=0.29,String(scale));
    } finally {a.physics.dispose();}
  }
});
