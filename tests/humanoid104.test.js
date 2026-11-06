import test from 'node:test';
import assert from 'node:assert/strict';
import {Humanoid104,Signal104,bindHumanoid104} from '../epikblox-blank/public/humanoid104.js';
import fs from 'node:fs/promises';
import {transform} from 'esbuild';
import {patchHumanoid104} from '../src/humanoid104.js';
import {patchGameplayLab97} from '../src/game-feel97.js';
const fresh=()=>{
 const actor={time:0,body:{translation:()=>({x:0,y:0,z:0})},input:{},grounded:true,state:'Idle',speed:0};
 return {actor,h:new Humanoid104(actor,{})};
};
test('Humanoid normalizes shared movement packet; menu clears all queued actions',()=>{
 const {h,actor}=fresh();h.RequestJump();h.MoveTo({x:10,y:0,z:0});
 let p=h.ResolveInput({n:24,x:1,z:1});assert.equal(p.n,24);assert.ok(Math.abs(Math.hypot(p.x,p.z)-1)<1e-10);assert.equal(p.j,true);
 h.RequestJump();actor.jumpUntil=42;p=h.ResolveInput({n:25,x:1,z:0,j:true},true);
 assert.deepEqual([p.x,p.z,p.j,actor.jumpUntil,h.destination],[0,0,false,0,null]);
 assert.equal(h.ResolveInput({x:0,z:0}).j,false);
});
test('MoveTo completes, times out, and manual movement cancels it',()=>{
 const {h,actor}=fresh(),results=[];h.MoveToFinished.Connect(v=>results.push(v));
 h.MoveTo({x:0,y:0,z:0});h.ResolveInput({});assert.deepEqual(results,[true]);
 h.MoveTo({x:8,y:0,z:0});assert.equal(h.ResolveInput({}).x,1);actor.time=9;h.ResolveInput({});assert.deepEqual(results,[true,false]);
 h.MoveTo({x:8,y:0,z:0});h.ResolveInput({x:0,z:1});assert.deepEqual(results,[true,false,false]);
 assert.equal(h.MoveTo({x:NaN,y:0,z:0}),false);
});
test('jump, fall, landing and grounded animation have distinct transition events',()=>{
 const {h,actor}=fresh(),states=[],jumps=[],lands=[];h.StateChanged.Connect((a,b)=>states.push(b));h.Jumping.Connect(v=>jumps.push(v));h.Landed.Connect(()=>lands.push(1));
 h.SyncMotion();h.SyncMotion();states.length=0;lands.length=0;
 Object.assign(actor,{grounded:false,state:'Jump',speed:16});assert.equal(h.AnimationState(actor),'Jump');h.SyncMotion();
 actor.state='Fall';assert.equal(h.AnimationState(actor),'Fall');
 Object.assign(actor,{grounded:true,state:'Idle',speed:0});assert.equal(h.AnimationState(actor),'Idle');h.SyncMotion();h.SyncMotion();
 assert.deepEqual(states,['Jumping','Freefall','Landed','Running']);assert.deepEqual(jumps,[true,false]);assert.equal(lands.length,1);
 assert.equal(h.AnimationState({state:'Walk',speed:0}),'Idle');
 assert.equal(h.AnimationState({state:'Climb',speed:4}),'Climb');
 assert.equal(h.AnimationState({state:'Walk',swimming:true,speed:4}),'Swim');
});
test('authoritative death and respawn are idempotent; observers cannot change damage',()=>{
 const {h}=fresh(),events=[];h.Died.Connect(()=>events.push('dead'));h.Respawned.Connect(()=>events.push('alive'));h.HealthChanged.Connect(v=>events.push(v));
 h.ApplySnapshot({health:50,maxHealth:100,dead:false});h.ApplySnapshot({health:0,dead:true});h.ApplySnapshot({health:0,dead:true});
 assert.equal(h.GetState(),'Dead');h.ApplySnapshot({health:100,dead:false});h.ApplySnapshot({health:100,dead:false});
 assert.deepEqual(events,[50,'dead',0,'alive',100]);assert.equal(h.TakeDamage,undefined);
});
test('tools deduplicate authoritative actions and retain existing visual methods',()=>{
 const {h,actor}=fresh();actor.humanoid=h;const calls=[],visual={setEquipment(t){calls.push(['equip',t]);},swing(n,id){calls.push([n,id]);}};
 const events=[];h.Equipped.Connect(t=>events.push(t));h.Unequipped.Connect(t=>events.push(-t));h.Activated.Connect((n,id)=>events.push(id));
 bindHumanoid104(visual,actor);bindHumanoid104(visual,actor);visual.setEquipment(3);visual.setEquipment(3);visual.swing('Swing',24);visual.swing('Swing',24);visual.setEquipment(4);
 assert.deepEqual(events,[3,24,-3,4]);assert.equal(calls.filter(c=>c[0]==='Swing').length,1);
 h.ApplySnapshot({dead:true});assert.equal(h.Activate('Swing',25),false);
});
test('destroy disconnects lifecycle listeners and cancels pending movement',()=>{
 const {h}=fresh();const c=h.StateChanged.Connect(()=>assert.fail('disposed observer'));h.MoveTo({x:5,y:0,z:0});h.Destroy();h.Destroy();
 assert.equal(c.Connected,false);assert.equal(h.destination,null);assert.equal(h.MoveTo({x:5,y:0,z:0}),false);h.SyncMotion();
 const s=new Signal104();let n=0;let second;s.Connect(()=>second.Disconnect());second=s.Connect(()=>n++);s.Fire();assert.equal(n,0);
});
test('actual client adapter composes with both private modes and rejects changed boundaries',async()=>{
 const before=await fs.readFile(new URL('../qa/humanoid104/game103-before.js',import.meta.url),'utf8');
 const after=patchHumanoid104(before);assert.equal(patchHumanoid104(after),after);await transform(after);
 for(const mode of ['baseline','checkpoint'])await transform(patchGameplayLab97(after,{mode}));
 assert.throws(()=>patchHumanoid104(before.replace('function $f(O,ee){','function changed(O,ee){')),/signature changed/);
 for(const [start,end]of [['var Iu=class','function ky('],['function gn(O)','let Er='],['function ep(O','function qu(']]){
  const extract=s=>s.slice(s.indexOf(start),s.indexOf(end,s.indexOf(start)));
  assert.equal(extract(after).replace('Iu=__humanoidPhysics104(Iu);',''),extract(before));
 }
 assert.match(after,/wt.push\(tt\)/);assert.match(after,/tt=dt.humanoid.ResolveInput\(tt,/);
});
