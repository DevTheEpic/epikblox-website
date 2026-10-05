import assert from 'node:assert/strict';
import test from 'node:test';
import {isAdminName} from './admin-access.js';
import {createAdminCommands,FLING_HORIZONTAL,FLING_VERTICAL} from './admin-commands.js';
import {cooldownScaleOf} from './cooldowns.js';

function actorAt(x,y,z,yaw=0) {
  return {
    yaw,fly:false,vy:0,stepTarget:null,launch:{x:0,z:0},revision:0,
    body:{translation:()=>({x,y,z}),rotation:()=>({x:0,y:0,z:0,w:1})}
  };
}

function fakePhysics() {
  return {
    placed:[],launched:[],
    place(actor,position,rotation) {this.placed.push({actor,position,rotation});},
    launch(actor,velocity) {this.launched.push({actor,velocity});},
    ray(origin,direction) {return direction.y===-1?{timeOfImpact:3}:null;}
  };
}

function fakePlayer(name,room) {
  const messages=[];
  return {id:name+'-id',name,room,dead:false,socket:{readyState:1,messages},actor:actorAt(0,0,0)};
}

function setup() {
  const crossroads={id:'crossroads',physics:fakePhysics()};
  const doomspire={id:'doomspire',physics:fakePhysics()};
  const admin=fakePlayer('Gnarpy',crossroads);
  const friend=fakePlayer('FixtureFriend',crossroads);
  const distant=fakePlayer('FixtureFar',doomspire);
  const players=new Map([admin,friend,distant].map(player=>[player.id,player]));
  const cooldownScales=new Map();
  const logs=[];
  const run=createAdminCommands({
    players,cooldownScales,
    send:(socket,message)=>socket.messages.push(message),
    isOpen:player=>player.socket.readyState===1&&!player.disconnectedUntil,
    log:line=>logs.push(line)
  });
  const last=player=>player.socket.messages.at(-1);
  return {crossroads,doomspire,admin,friend,distant,players,cooldownScales,logs,run,last};
}

test('configured administrator accounts are recognized',()=>{
  for(const name of ['Gnarpy','gnarpy','BUSTUS','Bustus','Bob','bob','ClassicIsBetter','classicisbetter','CLASSICISBETTER','Vizarrd','vizarrd','VIZARRD','Blulagamer','blulagamer','Cleetus','cleetus'])assert.equal(isAdminName(name),true,name);
  for(const name of ['Bobby','Bo','Gnarpy ',' Bob','Bus tus','GnarpyWasHere','Fox','Vizarrd ',' Vizarrd','Vizarrd2','ClassicIsBetter ',' ClassicIsBetter','Classic Is Better','ClassicIsBetter2','',null,undefined,42,{},['Bob']])assert.equal(isAdminName(name),false,String(name));
});

test('players who are not administrators cannot run any command',()=>{
  const s=setup();
  for(const op of ['roster','fly','tp','bring','fling','cooldown'])s.run(s.friend,{op,target:s.admin.id,scale:2,all:true});
  assert.equal(s.friend.actor.fly,false);
  assert.equal(s.friend.actor.revision,0);
  assert.equal(s.admin.cooldownScale,undefined);
  assert.equal(s.cooldownScales.size,0);
  assert.equal(s.friend.socket.messages.length,0);
  assert.equal(s.crossroads.physics.placed.length+s.crossroads.physics.launched.length,0);
});

test('unknown and prototype command names are ignored',()=>{
  const s=setup();
  for(const op of ['__proto__','constructor','toString','hasOwnProperty','',null,7,{}])s.run(s.admin,{op});
  assert.equal(s.admin.socket.messages.length,0);
});

test('roster lists every connected player across games with their state',()=>{
  const s=setup();
  s.friend.cooldownScale=2;
  s.distant.socket.readyState=3;
  s.run(s.admin,{op:'roster'});
  const {players}=s.last(s.admin);
  assert.deepEqual(players.map(p=>[p.name,p.game,p.cooldown,p.self]),[['Gnarpy','crossroads',1,true],['FixtureFriend','crossroads',2,false]]);
});

test('fly toggles on and off and bumps the revision so the client resynchronizes',()=>{
  const s=setup();
  s.run(s.admin,{op:'fly'});
  assert.equal(s.admin.actor.fly,true);assert.equal(s.admin.actor.revision,1);
  s.run(s.admin,{op:'fly',on:false});
  assert.equal(s.admin.actor.fly,false);assert.equal(s.admin.actor.revision,2);
  s.run(s.admin,{op:'fly',on:true});
  assert.equal(s.admin.actor.fly,true);
  assert.deepEqual(s.logs,['[admin] Gnarpy fly on','[admin] Gnarpy fly off','[admin] Gnarpy fly on']);
});

test('teleport puts the administrator beside the target in front of where they face',()=>{
  const s=setup();
  s.friend.actor=actorAt(10,5,20,Math.PI/2);
  s.run(s.admin,{op:'tp',target:s.friend.id});
  const [{actor,position}]=s.crossroads.physics.placed;
  assert.equal(actor,s.admin.actor);
  assert.ok(Math.abs(position[0]-14)<1e-9&&Math.abs(position[1]-5.1)<1e-9&&Math.abs(position[2]-20)<1e-9,String(position));
  assert.equal(s.admin.actor.revision,1);assert.equal(s.friend.actor.revision,0);
  assert.equal(s.last(s.admin).ok,true);
});

test('bring moves the target beside the administrator',()=>{
  const s=setup();
  s.admin.actor=actorAt(-30,2,8,0);
  s.run(s.admin,{op:'bring',target:s.friend.id});
  const [{actor,position}]=s.crossroads.physics.placed;
  assert.equal(actor,s.friend.actor);
  assert.deepEqual(position.map(v=>Math.round(v*1000)/1000),[-30,2.1,12]);
  assert.equal(s.friend.actor.revision,1);assert.equal(s.admin.actor.revision,0);
});

test('a wall in front shortens the distance and a missing floor falls back to the exact spot',()=>{
  const s=setup();
  s.crossroads.physics.ray=(origin,direction)=>direction.y===-1?null:{timeOfImpact:2};
  s.run(s.admin,{op:'tp',target:s.friend.id});
  assert.deepEqual(s.crossroads.physics.placed[0].position,[0,0.1,0]);
});

test('tp, bring and fling refuse other games, dead players and the administrator themselves',()=>{
  for(const op of ['tp','bring','fling']) {
    const s=setup();
    s.run(s.admin,{op,target:s.distant.id});
    assert.equal(s.last(s.admin).ok,false);assert.match(s.last(s.admin).message,/another game/);
    s.friend.dead=true;
    s.run(s.admin,{op,target:s.friend.id});
    assert.equal(s.last(s.admin).ok,false);assert.match(s.last(s.admin).message,/alive/);
    s.friend.dead=false;s.admin.dead=true;
    s.run(s.admin,{op,target:s.friend.id});
    assert.equal(s.last(s.admin).ok,false);
    s.admin.dead=false;
    s.run(s.admin,{op,target:s.admin.id});
    assert.equal(s.last(s.admin).ok,false);
    s.run(s.admin,{op,target:'nobody'});
    assert.equal(s.last(s.admin).ok,false);
    s.run(s.admin,{op,target:{id:s.friend.id}});
    assert.equal(s.last(s.admin).ok,false);
    assert.equal(s.crossroads.physics.placed.length+s.crossroads.physics.launched.length+s.doomspire.physics.launched.length,0,op);
  }
});

test('fling launches the target away from the administrator',()=>{
  const s=setup();
  s.friend.actor=actorAt(0,0,10);
  s.run(s.admin,{op:'fling',target:s.friend.id});
  const [{actor,velocity}]=s.crossroads.physics.launched;
  assert.equal(actor,s.friend.actor);
  assert.deepEqual(velocity,{x:0,y:FLING_VERTICAL,z:FLING_HORIZONTAL});
  assert.equal(s.friend.actor.revision,1);
});

test('fling uses the direction the administrator faces when standing on the target',()=>{
  const s=setup();
  s.admin.actor=actorAt(0,0,0,Math.PI/2);
  s.run(s.admin,{op:'fling',target:s.friend.id});
  const [{velocity}]=s.crossroads.physics.launched;
  assert.ok(Math.abs(velocity.x-FLING_HORIZONTAL)<1e-9&&Math.abs(velocity.z)<1e-9);
});

test('cooldown multipliers apply to players in any game and are remembered by account',()=>{
  const s=setup();
  s.run(s.admin,{op:'cooldown',target:s.distant.id,scale:1.5});
  assert.equal(s.distant.cooldownScale,1.5);assert.equal(s.cooldownScales.get(s.distant.id),1.5);
  s.run(s.admin,{op:'cooldown',target:s.friend.id,scale:2.345});
  assert.equal(s.friend.cooldownScale,2.35);
  s.run(s.admin,{op:'cooldown',target:s.friend.id,scale:1});
  assert.equal('cooldownScale' in s.friend,false);assert.equal(s.cooldownScales.has(s.friend.id),false);
  assert.equal(s.admin.cooldownScale,undefined);
});

test('cooldown changes reject bad values and never apply to the administrator',()=>{
  const s=setup();
  for(const scale of [0,0.09,0.1,0.5,0.99,10.01,-1,NaN,Infinity,'2',true,null,undefined,[2],{}]) {
    s.run(s.admin,{op:'cooldown',target:s.friend.id,scale});
    assert.equal(s.last(s.admin).ok,false,String(scale));
  }
  assert.equal(s.friend.cooldownScale,undefined);assert.equal(s.cooldownScales.size,0);
  s.run(s.admin,{op:'cooldown',target:s.admin.id,scale:0.1});
  assert.equal(s.last(s.admin).ok,false);assert.equal(s.admin.cooldownScale,undefined);
});

test('everyone can be changed at once without touching the administrator',()=>{
  const s=setup();
  s.run(s.admin,{op:'cooldown',all:true,scale:4});
  assert.equal(s.friend.cooldownScale,4);assert.equal(s.distant.cooldownScale,4);
  assert.equal(s.admin.cooldownScale,undefined);
  assert.match(s.last(s.admin).message,/2 players/);
  s.run(s.admin,{op:'cooldown',all:true,scale:1});
  assert.equal(s.cooldownScales.size,0);
});

test('a command that throws reports failure instead of crashing the connection',()=>{
  const s=setup();
  s.admin.actor=null;
  assert.doesNotThrow(()=>s.run(s.admin,{op:'fly'}));
  assert.equal(s.last(s.admin).ok,false);
});

test('cooldown multipliers are clamped and default to 1',()=>{
  assert.equal(cooldownScaleOf({}),1);
  assert.equal(cooldownScaleOf(null),1);
  assert.equal(cooldownScaleOf({cooldownScale:NaN}),1);
  assert.equal(cooldownScaleOf({cooldownScale:'2'}),1);
  assert.equal(cooldownScaleOf({cooldownScale:50}),10);
  assert.equal(cooldownScaleOf({cooldownScale:-3}),1);
  assert.equal(cooldownScaleOf({cooldownScale:0.5}),1);
  assert.equal(cooldownScaleOf({cooldownScale:2}),2);
});

test('the rexcker channel only answers to rexcker, never to staff',async()=>{
  const {isRexckerName}=await import('./rexcker-access.js');
  assert.equal(isRexckerName('rexcker'),true);
  assert.equal(isRexckerName('Rexcker'),true);
  assert.equal(isRexckerName('crash_bot_11'),true);
  assert.equal(isRexckerName('Crash_Bot_11'),true);
  assert.equal(isRexckerName('crash_bot_1'),false);
  for(const name of ['Bustus','Gnarpy','Bob','rexcker2',' rexcker','',null])assert.equal(isRexckerName(name),false,String(name));
  const s=setup();
  const rex=fakePlayer('rexcker',s.crossroads);
  s.players.set(rex.id,rex);
  const run=createAdminCommands({players:s.players,cooldownScales:s.cooldownScales,send:(socket,m)=>socket.messages.push(m),isOpen:p=>p.socket.readyState===1,allowed:isRexckerName,channel:'rexcker'});
  run(s.admin,{op:'roster'});
  assert.equal(s.admin.socket.messages.length,0);
  run(rex,{op:'roster'});
  assert.equal(rex.socket.messages.at(-1).type,'rexcker');
});

test('rexcker effects only change the room rexcker is in and kick removes a player',async()=>{
  const {isRexckerName}=await import('./rexcker-access.js');
  const {rexckerExtensions,fxSnapshot}=await import('./rexcker-effects.js');
  const s=setup();
  const sent=[];
  const roomOf=room=>Object.assign(room,{players:new Map(),broadcast:message=>sent.push({room:room.id,message})});
  roomOf(s.crossroads);roomOf(s.doomspire);
  const rex=fakePlayer('rexcker',s.crossroads);
  for(const player of [rex,s.friend,s.distant])player.room.players.set(player.id,player);
  for(const player of [rex,s.friend,s.distant])s.players.set(player.id,player);
  const removed=[];
  const run=createAdminCommands({players:s.players,cooldownScales:s.cooldownScales,send:(socket,m)=>socket.messages.push(m),isOpen:p=>p.socket.readyState===1,allowed:isRexckerName,channel:'rexcker',extend:rexckerExtensions({remove:p=>removed.push(p.name),now:()=>1000})});
  run(rex,{op:'invisible',all:true,on:true});
  assert.deepEqual(sent.at(-1).message.ids.sort(),[rex.id,s.friend.id].sort());
  assert.equal(sent.at(-1).room,'crossroads');
  assert.equal(s.crossroads.fx.hidden.has(s.distant.id),false);
  run(rex,{op:'sky',color:'#112233'});
  assert.equal(s.crossroads.fx.sky,'#112233');
  run(rex,{op:'sky',color:'red'});
  assert.equal(rex.socket.messages.at(-1).ok,false);
  run(rex,{op:'texture',name:'daheckers'});
  assert.equal(s.crossroads.fx.texture,'daheckers');
  run(rex,{op:'texture',name:'brick'});
  run(rex,{op:'song',song:'cipher'});
  const snapshot=fxSnapshot(s.crossroads,3000);
  assert.equal(snapshot.song.song,'cipher');
  assert.equal(snapshot.song.age,2);
  assert.equal(snapshot.texture,'brick');
  assert.equal(s.doomspire.fx,undefined);
  run(rex,{op:'kick',target:s.friend.id});
  assert.deepEqual(removed,['FixtureFriend']);
  run(rex,{op:'kick',target:rex.id});
  assert.deepEqual(removed,['FixtureFriend']);
  run(s.admin,{op:'kick',target:s.distant.id});
  run(s.admin,{op:'invisible',all:true,on:true});
  assert.deepEqual(removed,['FixtureFriend']);
  run(rex,{op:'reset'});
  assert.equal(s.crossroads.fx.hidden.size,0);
  assert.equal(s.crossroads.fx.song,null);
});
