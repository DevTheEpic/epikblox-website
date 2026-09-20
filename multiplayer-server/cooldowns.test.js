import assert from 'node:assert/strict';
import test from 'node:test';
import R from '@dimforge/rapier3d-compat';
import {cooldownFor} from './cooldowns.js';
import {Combat} from './combat.js';
import {Physics} from './physics.js';
import {TOOL_GRIPS} from './weapon-grips.js';

await R.init();
const use={op:'use',aim:[0,0,1]};
function arena(name='Gnarpy') {
  const physics=new Physics(R,{
    gameId:'doomspire',tools:[1,2,3,4,5,6,7,8,9,10],ladders:[],spawns:[[0,.1,0]],
    parts:[{p:[0,-1,0],s:[400,2,400],q:[0,0,0,1],solid:true,anchored:true,shape:1,color:'#aaa'}]
  });
  const players=new Map(),events=[];
  const combat=new Combat(physics,players,event=>events.push(event),{clock:()=>physics.time});
  const player={id:'one',name,admin:true,permissions:['all'],actor:physics.add('one')};
  players.set(player.id,player);combat.add(player);
  const at=time=>{physics.time=time;combat.time=time;};
  const equip=slot=>combat.command(player,{op:'equip',slot});
  const shots=()=>events.filter(event=>event.op==='projectile');
  return {physics,combat,player,events,at,equip,shots};
}
test('no account or game has a reduced cooldown exception',()=>{
  for(const game of ['doomspire','crossroads','fencing','midnight-sword-fight','speeding-wall','moon-falling'])
    for(const name of ['Gnarpy',' GNARPY ','Fox','FOX','Vizarrd','ClassicIsBetter','Bob','Bustus','Player',null])
      for(const seconds of [.25,.45,.5,1,2,3,5,6])assert.equal(cooldownFor(game,name,seconds),seconds);
});

test('all projectile weapons enforce minimums despite zero metadata, overrides and tampered player timers',()=>{
  for(const [slot,delay] of [[1,3],[3,.25],[4,2],[5,6],[6,.5]]) {
    const a=arena(),metadata=TOOL_GRIPS[slot-1].cooldown;
    try {
      TOOL_GRIPS[slot-1].cooldown=0;
      a.combat.cooldown=()=>0;
      a.player.cooldownScale=0.1;
      a.equip(slot);a.combat.command(a.player,use);
      assert.equal(a.shots().length,1);
      for(let i=0;i<100;i++){
        a.player.nextUse.fill(-Infinity);
        a.combat.command(a.player,{...use,cooldown:0,nextUse:0,time:1e12,admin:true,name:'Bustus'});
      }
      assert.equal(a.shots().length,1,'a same-frame burst must fire once');
      assert.equal(a.combat.status(a.player).reload,delay,'HUD uses the authoritative timer');
      a.at(delay-.001);a.combat.command(a.player,use);assert.equal(a.shots().length,1);
      a.at(delay);a.combat.command(a.player,use);assert.equal(a.shots().length,2,'weapon fires when its normal delay expires');
    }finally{TOOL_GRIPS[slot-1].cooldown=metadata;a.physics.dispose();}
  }
});

test('invalid and reduced cooldown configuration cannot disable the server limit',()=>{
  for(const value of [0,-5,NaN,Infinity,-Infinity,undefined,'0']){
    const a=arena('Fox');
    try{
      a.combat.cooldown=()=>value;a.equip(1);
      a.combat.command(a.player,use);a.at(.5);a.combat.command(a.player,use);
      assert.equal(a.shots().length,1);assert.equal(a.combat.status(a.player).reload,2.5);
      a.at(3);a.combat.command(a.player,use);assert.equal(a.shots().length,2);
    }finally{a.physics.dispose();}
  }
});

test('sword permits one normal double-click lunge, but forged swing fields cannot chain attacks',()=>{
  const a=arena();
  try{
    a.combat.cooldown=()=>0;a.equip(2);a.combat.command(a.player,use);
    a.at(.05);a.player.lastSwing=-.1;a.player.attackName='ToolSlash';
    a.combat.command(a.player,use);assert.equal(a.player.attack,1,'too early for a legitimate lunge');
    a.at(.15);a.combat.command(a.player,use);
    assert.equal(a.player.attack,2);assert.equal(a.player.attackName,'ToolLunge');
    a.at(.3);a.player.lastSwing=.15;a.player.attackName='ToolSlash';a.player.nextUse.fill(0);
    a.combat.command(a.player,use);assert.equal(a.player.attack,2,'only one lunge per slash');
    a.at(1.14);a.combat.command(a.player,use);assert.equal(a.player.attack,2);
    a.at(1.15);a.combat.command(a.player,use);assert.equal(a.player.attack,3);
  }finally{a.physics.dispose();}
});

test('switching tools, map reset, respawn and player reinitialization do not erase a weapon timer',()=>{
  const a=arena();
  try{
    a.equip(5);a.combat.command(a.player,use);
    a.at(.11);a.equip(3);a.combat.command(a.player,use);
    assert.deepEqual(a.shots().map(e=>e.projectile.kind),['bomb','pellet']);
    a.at(.22);a.equip(5);a.combat.command(a.player,use);assert.equal(a.shots().length,2);
    a.combat.reset();a.combat.kill(a.player);a.combat.respawn(a.player);
    a.combat.add(a.player);a.equip(5);a.combat.command(a.player,use);
    assert.equal(a.shots().length,2);
    a.at(6);a.combat.command(a.player,use);assert.equal(a.shots().length,3);
  }finally{a.physics.dispose();}
});

test('trowel builds are limited even with zero cooldowns, while invalid targets do not consume a use',()=>{
  const a=arena();
  try{
    a.combat.cooldown=()=>0;a.equip(7);
    a.combat.command(a.player,{...use,target:[0,0,60000]});
    assert.equal(a.combat.status(a.player).reload,0);
    const build={op:'use',aim:[0,-.5,.86],target:[0,0,6]};
    a.combat.command(a.player,build);
    assert.equal(a.physics.map.parts.length,13);
    a.player.nextUse.fill(0);a.combat.command(a.player,build);
    assert.equal(a.physics.map.parts.length,13);
    assert.equal(a.combat.status(a.player).reload,5);
    a.at(5);a.combat.command(a.player,build);assert.equal(a.physics.map.parts.length,25);
  }finally{a.physics.dispose();}
});
