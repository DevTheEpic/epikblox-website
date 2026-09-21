import test from 'node:test';
import assert from 'node:assert/strict';
import R from '@dimforge/rapier3d-compat';
import {Physics} from './physics.js';
import {Combat} from './combat.js';
import {createFrameSync,sampleEligible,samplePosition,SAMPLE_DELAY,SAMPLE_DURATION,SAMPLE_INTERVAL} from './frame-sync.js';

await R.init();
function arena({size=400,ceiling=false}={}){
 const parts=[{p:[0,-1,0],s:[size,2,size],q:[0,0,0,1],solid:true,anchored:true,shape:1,color:'#aaa'}];
 if(ceiling)parts.push({p:[0,9,0],s:[size,2,size],q:[0,0,0,1],solid:true,anchored:true,shape:1,color:'#aaa'});
 const physics=new Physics(R,{gameId:'crossroads',tools:[1,2,3,4],parts,ladders:[],spawns:[[0,.1,0]]});
 const players=new Map(),combat=new Combat(physics,players,()=>{}, {clock:()=>physics.time});
 const room={physics,combat,players};
 const socket=()=>({readyState:1,messages:[],closed:[],close(...args){this.closed.push(args);this.readyState=3;}});
 const player={id:'owner',playerId:4,name:'Bustus',room,actor:physics.add('owner'),socket:socket(),queue:[],held:{}};
 const other={id:'other',playerId:5,name:'Fixture',room,actor:physics.add('other',[7,.1,0]),socket:socket(),queue:[],held:{}};
 for(const p of [player,other]){players.set(p.id,p);combat.add(p);}for(let i=0;i<30;i++)physics.step();
 return {physics,combat,player,other,room};
}
function gate(a){let clock=1000;const api=createFrameSync({now:()=>clock,makeKey:()=> 'fixture-key',send:(socket,data)=>socket.messages.push(data)});api.register(a.player);api.register(a.other);return {api,at:time=>clock=time,clock:()=>clock};}
const ready={op:'ready',view:[0,0,1]};
test('profile selection requires both signed account number and account name',()=>{
 assert(sampleEligible({playerId:4,name:'BUSTUS'}));
 for(const value of [{playerId:5,name:'Bustus'},{playerId:4,name:'Gnarpy'},{name:'Bustus'},{playerId:'4',name:'Bustus'},{playerId:4,name:' Bustus'},null])assert.equal(sampleEligible(value),false);
});
test('placement requires open ground, headroom, and sight of the target',()=>{
 for(const options of [{},{size:8},{ceiling:true}]){
  const a=arena(options);try{const spot=samplePosition(a.player,ready.view);if(Object.keys(options).length)assert.equal(spot,null);else{assert(spot);assert(Math.abs(spot[1])<.2);assert(Math.hypot(spot[0],spot[2])>=10);}}finally{a.physics.dispose();}
 }
});
test('only one recipient holds a profile and no event is sent to bystanders',()=>{
 const a=arena(),g=gate(a);try{
  assert.equal(g.api.handle(a.player,ready),false);g.at(1000+SAMPLE_DELAY);
  assert.equal(g.api.handle(a.other,{...ready,playerId:4,name:'Bustus',target:'owner'}),false);
  assert(g.api.handle(a.player,ready));assert(g.api.locked(a.player));assert.equal(g.api.locked(a.other),false);
  assert.equal(a.player.socket.messages.length,1);assert.equal(a.other.socket.messages.length,0);
  assert.equal(g.api.handle({...a.player,id:'duplicate',socket:a.other.socket},ready),false);
  assert.equal(a.player.equipped,0);assert(a.player.actor.motionHold);
  g.api.handle(a.player,{op:'finish',key:'fixture-key'});assert(g.api.locked(a.player),'early completion is ignored');
  g.at(1000+SAMPLE_DELAY+SAMPLE_DURATION);g.api.tick();
  assert.equal(a.player.actor.motionHold,undefined);assert.deepEqual(a.player.socket.closed,[[4006,'Session ended']]);
  assert.equal(a.other.socket.closed.length,0);assert.equal(a.other.socket.messages.length,0);
 }finally{g.api.dispose();a.physics.dispose();}
});
test('disconnect releases the hold and reconnect cannot retrigger during the interval',()=>{
 const a=arena(),g=gate(a);try{
  g.at(1000+SAMPLE_DELAY);assert(g.api.handle(a.player,ready));const old=a.player.socket;
  g.api.detach(a.player,old);assert.equal(a.player.actor.motionHold,undefined);assert.equal(g.api.locked(a.player),false);
  g.api.register(a.player);g.at(1000+SAMPLE_DELAY*2);assert.equal(g.api.handle(a.player,ready),false);
  g.at(1000+SAMPLE_DELAY+SAMPLE_INTERVAL);assert(g.api.handle(a.player,ready));
  a.player.socket={readyState:1};g.api.tick();assert.equal(a.player.actor.motionHold,undefined);
 }finally{g.api.dispose();a.physics.dispose();}
});
test('held bodies cannot move, jump, fly, reset, or equip while other bodies keep moving',()=>{
 const a=arena(),g=gate(a);try{
  g.at(1000+SAMPLE_DELAY);assert(g.api.handle(a.player,ready));const before={...a.player.actor.body.translation()};
  for(let i=0;i<60;i++){a.physics.input(a.player.actor,{x:1,z:1,j:true,u:true});a.physics.input(a.other.actor,{x:1,z:0,j:false});a.physics.step();}
  assert.deepEqual({...a.player.actor.body.translation()},before);assert(a.other.actor.body.translation().x>18);
  a.combat.command(a.player,{op:'equip',slot:1});assert.equal(a.player.equipped,0);
  a.combat.command(a.player,{op:'reset'});a.combat.kill(a.player);assert.equal(a.player.dead,false);
  g.api.detach(a.player,a.player.socket);for(let i=0;i<30;i++){a.physics.input(a.player.actor,{x:1,z:0,j:false});a.physics.step();}
  assert(a.player.actor.body.translation().x>before.x+4);
 }finally{g.api.dispose();a.physics.dispose();}
});
