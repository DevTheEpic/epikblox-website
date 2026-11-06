// EpikBlox character controller. Native source comparison/provenance: reference/humanoid104.md.
// Rapier remains the collision solver; network health, damage and cooldowns remain authoritative.
export const HUMANOID104 = Object.freeze({
  version:104, walkSpeed:16, jumpSpeed:50, gravity:196.2,
  fixedStep:1/120, moveToTimeout:8, moveToRadius:.3, movingThreshold:.15,
  floorProbe:.3, floorNormal:.5, maximumCarryPerStep:1, carryPlatforms:false
});
const finite=n=>Number.isFinite(n)?n:0;
const vector=v=>({x:finite(v?.x),y:finite(v?.y),z:finite(v?.z)});
const zero=()=>({x:0,y:0,z:0});
const rotate=(p,q)=>{
  const tx=2*(q.y*p.z-q.z*p.y),ty=2*(q.z*p.x-q.x*p.z),tz=2*(q.x*p.y-q.y*p.x);
  return {x:p.x+q.w*tx+q.y*tz-q.z*ty,y:p.y+q.w*ty+q.z*tx-q.x*tz,z:p.z+q.w*tz+q.x*ty-q.y*tx};
};
export class Signal104 {
  constructor(){this.listeners=new Set();}
  Connect(fn){
    if(typeof fn!=='function')throw TypeError('Signal requires a function');
    const entry={fn,connected:true};this.listeners.add(entry);
    return {get Connected(){return entry.connected;},Disconnect:()=>{entry.connected=false;this.listeners.delete(entry);}};
  }
  Fire(...args){for(const entry of [...this.listeners])if(entry.connected){try{entry.fn(...args);}catch(error){console.error('Humanoid listener:',error);}}}
  Destroy(){for(const entry of this.listeners)entry.connected=false;this.listeners.clear();}
}
export class Humanoid104 {
  constructor(actor,physics){
    this.actor=actor;this.physics=physics;this.RootPart=actor.body;this.Rig=null;
    this.Health=100;this.MaxHealth=100;this.MoveDirection=zero();this.FloorPart=null;
    this.state='Freefall';this.speed=0;this.tool=0;this.attack=null;this.destroyed=false;
    this.floor=null;this.floorVelocity=zero();this.destination=null;this.jumpRequested=false;
    this.signals=[];
    for(const name of ['StateChanged','Running','Jumping','FreeFalling','Climbing','Swimming','Landed','Died','Respawned','HealthChanged','MoveToFinished','Equipped','Unequipped','Activated','Destroying']){
      this[name]=new Signal104();this.signals.push(this[name]);
    }
  }
  GetState(){return this.state;}
  get WalkSpeed(){return HUMANOID104.walkSpeed;}
  get JumpPower(){return HUMANOID104.jumpSpeed;}
  Move(direction){
    const x=finite(direction?.x),z=finite(direction?.z),length=Math.max(1,Math.hypot(x,z));
    this.MoveDirection={x:x/length,y:0,z:z/length};return this.MoveDirection;
  }
  MoveTo(point){
    if(this.destroyed||this.actor.proxy||this.actor.dead||!point||!['x','y','z'].every(k=>Number.isFinite(point[k])))return false;
    this.finishMove(false);this.destination={point:vector(point),until:this.actor.time+HUMANOID104.moveToTimeout};return true;
  }
  finishMove(reached){if(this.destination){this.destination=null;this.MoveToFinished.Fire(reached);}}
  RequestJump(){if(!this.destroyed&&!this.actor.dead&&!this.actor.proxy)this.jumpRequested=true;}
  ResolveInput(input,blocked=false){
    const result={...input};
    if(blocked||this.actor.dead){this.ClearInput();return {...result,x:0,z:0,j:false,u:false,d:false,lookYaw:undefined};}
    if(Math.hypot(finite(input.x),finite(input.z))>.05)this.finishMove(false);
    if(this.destination){
      const p=this.RootPart.translation(),goal=this.destination.point,dx=goal.x-p.x,dz=goal.z-p.z,distance=Math.hypot(dx,dz);
      if(distance<HUMANOID104.moveToRadius&&Math.abs(goal.y-p.y)<2)this.finishMove(true);
      else if(this.actor.time>=this.destination.until)this.finishMove(false);
      else if(distance>1e-6){result.x=dx/distance;result.z=dz/distance;}
    }
    result.j=!!result.j||this.jumpRequested;this.jumpRequested=false;
    const move=this.Move({x:result.x,z:result.z});result.x=move.x;result.z=move.z;
    return result;
  }
  ClearInput(){
    this.Move(zero());this.jumpRequested=false;this.finishMove(false);
    this.actor.jumpUntil=0;this.actor.input={x:0,z:0,j:false,u:false,d:false,lookYaw:null};
  }
  transition(next){
    if(this.destroyed||next===this.state)return;
    const previous=this.state;this.state=next;
    for(const [state,event] of [['Jumping','Jumping'],['Freefall','FreeFalling']]){
      if(previous===state)this[event].Fire(false);if(next===state)this[event].Fire(true);
    }
    if(next==='Dead'){this.ClearInput();this.floor=null;this.FloorPart=null;this.Equip(0);this.Died.Fire();}
    if(previous==='Dead'&&next!=='Dead'){this.attack=null;this.Respawned.Fire();}
    if(next==='Landed')this.Landed.Fire();
    this.StateChanged.Fire(previous,next);
  }
  ApplySnapshot(snapshot){
    if(this.destroyed||!snapshot)return;
    const max=Number.isFinite(snapshot.maxHealth)&&snapshot.maxHealth>0?snapshot.maxHealth:this.MaxHealth;
    const health=snapshot.dead?0:Number.isFinite(snapshot.health)?Math.max(0,Math.min(max,snapshot.health)):Math.min(max,this.Health);
    const changed=health!==this.Health||max!==this.MaxHealth;this.Health=health;this.MaxHealth=max;
    if(snapshot.dead===true)this.transition('Dead');
    else if(snapshot.dead===false&&this.state==='Dead')this.transition('Freefall');
    if(changed)this.HealthChanged.Fire(this.Health,this.MaxHealth);
  }
  SyncMotion(motion=this.actor){
    if(this.destroyed)return;
    const speed=Math.max(0,finite(motion.speed)),grounded=motion.grounded||['Idle','Walk','Run','Sit'].includes(motion.state);
    let next=motion.dead||this.actor.dead||this.state==='Dead'?'Dead':
      motion.state==='Sit'?'Seated':motion.swimming?'Swimming':motion.climbing||motion.state==='Climb'?'Climbing':
      motion.fly?'Flying':grounded?'Running':motion.state==='Jump'?'Jumping':'Freefall';
    if(next==='Running'&&['Jumping','Freefall'].includes(this.state))next='Landed';
    const previous=this.state,previousSpeed=this.speed;this.transition(next);this.speed=speed;
    if(['Running','Landed'].includes(next)&&(speed!==previousSpeed||!['Running','Landed'].includes(previous)))this.Running.Fire(speed);
    if(next==='Climbing'&&(speed!==previousSpeed||previous!==next))this.Climbing.Fire(speed);
    if(next==='Swimming'&&(speed!==previousSpeed||previous!==next))this.Swimming.Fire(speed);
    if(!['Running','Landed'].includes(next)&&this.lastRunning){this.Running.Fire(0);}
    this.lastRunning=['Running','Landed'].includes(next)&&speed>HUMANOID104.movingThreshold;
  }
  AnimationState(motion){
    this.SyncMotion(motion);
    switch(this.state){
      case 'Dead':return 'Idle';case 'Seated':return 'Sit';case 'Jumping':return 'Jump';case 'Freefall':return 'Fall';
      case 'Climbing':return 'Climb';case 'Swimming':return this.speed>.2?'Swim':'SwimIdle';
      case 'Flying':return 'Idle';default:return this.speed>10?'Run':this.speed>HUMANOID104.movingThreshold?'Walk':'Idle';
    }
  }
  Equip(tool){if(this.destroyed||tool===this.tool)return;const old=this.tool;this.tool=tool||0;if(old)this.Unequipped.Fire(old);if(this.tool)this.Equipped.Fire(this.tool);}
  Activate(name,id){if(this.destroyed||this.state==='Dead'||!id||id===this.attack)return false;this.attack=id;this.Activated.Fire(name,id,this.tool);return true;}
  ResetPosition(){this.floor=null;this.FloorPart=null;this.floorVelocity=zero();this.ClearInput();}
  Destroy(){if(this.destroyed)return;this.ClearInput();this.Destroying.Fire();this.destroyed=true;for(const signal of this.signals)signal.Destroy();this.Rig=null;this.floor=null;}
}

function floorTransform(physics,part){
  const collider=physics.parts.colliders.get(part);
  if(!collider||!collider.isValid()||!collider.isEnabled())return null;
  return {p:collider.translation(),q:collider.rotation()};
}
// Private candidate: transform the standing point with its support, then sweep
// the capsule through that displacement. A wall still stops the character.
function carry(physics,actor){
  const h=actor.humanoid,old=h.floor;h.floorVelocity=zero();
  if(!old||!actor.grounded||actor.fly||actor.climbing||actor.swimming||actor.jumpUntil>actor.time)return;
  const now=floorTransform(physics,old.part);if(!now)return;
  const offset=rotate(old.local,now.q),p=actor.body.translation();
  const delta={x:now.p.x+offset.x-old.world.x,y:now.p.y+offset.y-old.world.y,z:now.p.z+offset.z-old.world.z};
  if(Math.hypot(delta.x,delta.y,delta.z)>HUMANOID104.maximumCarryPerStep){h.floor=null;return;}
  if(Math.hypot(delta.x,delta.y,delta.z)<1e-8)return;
  const moved=physics.sweep(actor,delta,false);
  physics.translate(actor,{x:p.x+moved.x,y:p.y+moved.y,z:p.z+moved.z});
  h.floorVelocity={x:moved.x/HUMANOID104.fixedStep,y:moved.y/HUMANOID104.fixedStep,z:moved.z/HUMANOID104.fixedStep};
}
function rememberFloor(physics,actor){
  const h=actor.humanoid;h.floor=null;h.FloorPart=null;
  if(!actor.grounded||actor.fly||actor.swimming)return;
  const p=actor.body.translation(),hit=physics.ray({x:p.x,y:p.y+.1,z:p.z},{x:0,y:-1,z:0},HUMANOID104.floorProbe,actor,c=>!c.isSensor());
  const part=hit?.collider?.userData?.part;
  if(!Number.isInteger(part)||hit.normal.y<HUMANOID104.floorNormal)return;
  const t=floorTransform(physics,part);if(!t)return;
  h.FloorPart=part;h.floor={part,world:vector(p),local:rotate({x:p.x-t.p.x,y:p.y-t.p.y,z:p.z-t.p.z},{x:-t.q.x,y:-t.q.y,z:-t.q.z,w:t.q.w})};
}
export function installHumanoidPhysics104(Base){return class HumanoidPhysics104 extends Base {
  constructor(...args){super(...args);this.humanoidOptions={carryPlatforms:false};}
  add(...args){const actor=super.add(...args);actor.humanoid=new Humanoid104(actor,this);return actor;}
  input(actor,input){super.input(actor,input);actor.humanoid?.Move(actor.input);}
  stepActor(actor){
    if(this.humanoidOptions.carryPlatforms){this.world.propagateModifiedBodyPositionsToColliders();carry(this,actor);}
    super.stepActor(actor);actor.humanoid.SyncMotion();
    if(this.humanoidOptions.carryPlatforms)rememberFloor(this,actor);
  }
  setDead(actor,dead){const was=actor.dead;super.setDead(actor,dead);if(dead)actor.humanoid?.transition('Dead');else if(was)actor.humanoid?.transition('Freefall');}
  place(actor,...args){super.place(actor,...args);if(!actor.proxy)actor.humanoid?.ResetPosition();}
  remove(id){this.players.get(id)?.humanoid?.Destroy();super.remove(id);}
  dispose(){if(this.humanoidDisposed)return;this.humanoidDisposed=true;for(const actor of this.players.values())actor.humanoid?.Destroy();super.dispose();}
};}
export function bindHumanoid104(visual,actor){
  if(!actor?.humanoid||visual.humanoid===actor.humanoid)return;
  const h=actor.humanoid;visual.humanoid=h;h.Rig=visual;
  // Read the current binding so reconnects cannot retain a discarded Humanoid.
  if(visual.humanoidBound104)return;visual.humanoidBound104=true;
  const equip=visual.setEquipment,swing=visual.swing;
  visual.setEquipment=function(tool){this.humanoid.Equip(tool);return equip.call(this,tool);};
  visual.swing=function(name,id){if(!this.dead&&this.humanoid.Activate(name,id))return swing.call(this,name,id);};
}
export function humanoidAnimation104(visual,motion){return visual.humanoid.AnimationState(motion);}
