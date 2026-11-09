import {TOOL_GRIPS} from './weapon-grips.js';
import {STEP} from './physics.js';
import {choosePlayerColor} from './player-colors.js';
import {accountNameColor} from './name-color.js';
import {PlaceBehaviors} from './place-behaviors.js';
import {useBuildingTool,paintColor} from './building-tools.js';
import {cooldownFor,cooldownScaleOf} from './cooldowns.js';
import {BOOMBOX_SLOT,canUseBoombox,isSongId,boomboxStatus} from './boombox.js';
import {EPIKCOLA_SLOT,COLA_DRINK_SECONDS,COLA_HEAL_AMOUNT,canUseEpikCola} from '../epikblox-blank/public/epikcola-config.js';

const add=(a,b)=>a.map((v,i)=>v+b[i]);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const mul=(a,n)=>a.map(v=>v*n);
const length=a=>Math.hypot(...a);
const unit=a=>mul(a,1/Math.max(.0001,length(a)));
const vec=a=>({x:a[0],y:a[1],z:a[2]});
const point=body=>{const p=body.translation();return [p.x,p.y,p.z];};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

// Server minimums are independent of account overrides and mutable tool metadata.
const weaponTarget=c=>c.userData?.player!=null ? !!c.userData.limb : !c.isSensor();
const minimumUseDelay=Object.freeze([3,.45,.25,2,6,.5,5,.25,.25,.25]);

export class Combat {
  #timing=new WeakMap();

  #usage(player) {
    let state=this.#timing.get(player);
    if(!state){state={ready:Array(13).fill(0),swordAt:-Infinity,swordAction:null,contacts:new WeakMap(),cola:null};this.#timing.set(player,state);}
    return state;
  }

  #isLunge(player) {
    const state=this.#usage(player),elapsed=this.time-state.swordAt;
    return state.swordAction==='slash'&&elapsed>=.12&&elapsed<.3;
  }

  #commitUse(player,slot,requested,lunge=false) {
    const state=this.#usage(player);
    const base=lunge?1:minimumUseDelay[slot-1],scale=cooldownScaleOf(player);
    const minimum=base*Math.max(1,Number.isFinite(scale)?scale:1);
    state.ready[slot]=this.time+Math.max(minimum,Number.isFinite(requested)?requested:minimum);
    if(slot===2){state.swordAt=this.time;state.swordAction=lunge?'lunge':'slash';}
    // Retained for compatibility only. This field is never the authority for firing.
    player.nextUse[slot]=state.ready[slot];
  }

  constructor(physics,players,broadcast,{clock=()=>Date.now()/1000,onDeath=()=>{}}={}) {
    this.physics=physics;this.players=players;this.broadcast=broadcast;
    this.clock=clock;this.startedAt=clock();this.nextReset=clock()+600;this.epoch=1;
    this.onDeath=onDeath;
    this.projectiles=new Map();this.serial=0;this.time=0;
    this.beacons=(physics.map.beacons||[]).map(ids=>({ids,until:0,height:0,healAt:0}));
    this.portals=physics.map.parts.map((p,id)=>({...p,id})).filter(p=>p.behavior==='teleporter');
    this.tools=physics.map.tools||[1,2,3,4];this.temporary=new Map();
    this.place=new PlaceBehaviors(this);
  }

  event(op,data={}) {this.broadcast({type:'combat',op,event:++this.serial,...data});}

  cooldown(player,seconds) {return cooldownFor(this.physics.map.gameId,player.name,seconds)*cooldownScaleOf(player);}

  add(player) {
    player.nameColor=Number.isSafeInteger(player.playerId) && player.playerId>0 ? accountNameColor(player.playerId) : choosePlayerColor(player.name,new Set([...this.players.values()].map(p=>p.nameColor)));
    player.health=player.maxHealth=100;player.kos=player.wipeouts=0;
    player.equipped=0;player.attack=0;player.attackName='';player.dead=false;
    player.protectedUntil=this.time+10;player.respawnAt=0;
    player.nextUse=Array(13).fill(0);player.lastSwing=-100;player.team=null;player.grabbed=null;player.paintColor=null;
    player.jumpPadAt=0;player.portalAt=0;player.nextEquip=0;
    player.boombox=null;player.nextBoombox=0;
  }

  status(player) {
    return {nameColor:player.nameColor,health:player.health,maxHealth:player.maxHealth,kos:player.kos,wipeouts:player.wipeouts,
      equipped:player.equipped,attack:player.attack,attackName:player.attackName,paintColor:player.paintColor,
      reload:Math.max(0,(this.#usage(player).ready[player.equipped]||0)-this.time),dead:player.dead,protected:this.time<player.protectedUntil,team:player.team,
      ...boomboxStatus(player,this.time),epikColaAllowed:canUseEpikCola(player.name),
      ...(this.#usage(player).cola?{epikCola:{n:this.#usage(player).cola.n,age:Math.max(0,this.time-this.#usage(player).cola.startedAt)}}:{})};
  }

  clockHour() {return this.physics.map.clockHour??(14+(this.clock()-this.startedAt)/6)%24;}

  snapshot() {
    return {epoch:this.epoch,clockHour:this.clockHour(),hint:this.place.hint(),resetIn:Math.max(0,this.nextReset-this.clock()),
      parts:this.physics.parts.snapshot(true),projectiles:[...this.projectiles.values()].map(p=>this.projectileState(p))};
  }

  command(player,data) {
    if(player.dead||player.accountPaused)return;
    if(data.op==='reset'){this.kill(player);return;}
    if(data.op==='equip') {
      const boomboxAllowed=data.slot===BOOMBOX_SLOT&&canUseBoombox(player.name);
      const colaAllowed=data.slot===EPIKCOLA_SLOT&&canUseEpikCola(player.name);
      if(Number.isInteger(data.slot)&&(data.slot===0||(data.slot>=1&&data.slot<=10&&this.tools.includes(data.slot))||boomboxAllowed||colaAllowed)&&this.time>=player.nextEquip) {
        player.equipped=data.slot;player.nextEquip=this.time+.1;
        player.grabbed=null;
        if(!colaAllowed)this.#usage(player).cola=null;
        this.event('equip',{id:player.id,slot:data.slot,p:point(player.actor.body)});
      }
      return;
    }
    if(data.op==='boombox'){this.boombox(player,data);return;}
    if(data.op==='cola'){this.drinkCola(player);return;}
    if(data.op!=='use'||!player.equipped||!Array.isArray(data.aim)||data.aim.length!==3||
      !data.aim.every(Number.isFinite)||length(data.aim)<.5||length(data.aim)>1.5)return;
    const slot=player.equipped;
    if(!Number.isInteger(slot)||slot<1||slot>minimumUseDelay.length||!this.tools.includes(slot))return;
    const lunge=slot===2&&this.#isLunge(player);
    if(this.time<this.#usage(player).ready[slot]&&!lunge)return;
    if(slot>=7) {
      if(useBuildingTool(this,player,data))this.#commitUse(player,slot,this.cooldown(player,minimumUseDelay[slot-1]));
      return;
    }
    const aim=unit(data.aim),p=point(player.actor.body);
    let origin=add(p,[0,4.2,0]);
    if(slot===2) {
      this.#commitUse(player,slot,this.cooldown(player,lunge?1:.45),lunge);
      player.lastSwing=this.time;
      player.attackName=lunge?'ToolLunge':'ToolSlash';player.attack++;
      this.event('sword',{id:player.id,p:origin,lunge,attack:player.attack});
      this.swordContact(player,lunge);
      return;
    }
    const expected=TOOL_GRIPS[slot-1].origin;
    let offset=expected;
    if(Array.isArray(data.muzzle)&&data.muzzle.length===3&&data.muzzle.every(Number.isFinite)&&length(sub(data.muzzle,expected))<.6)offset=data.muzzle;
    const yaw=player.actor.yaw,c=Math.cos(yaw),s=Math.sin(yaw);
    const muzzle=add(p,[offset[0]*c+offset[2]*s,offset[1],offset[2]*c-offset[0]*s]);
    const path=sub(muzzle,origin),distance=length(path);
    const block=this.physics.ray(vec(origin),vec(unit(path)),distance,player.actor,c=>!c.isSensor());
    origin=block?add(origin,mul(unit(path),Math.max(0,block.timeOfImpact-(slot===1?.56:1.035)))):muzzle;
    if(this.projectiles.size>=96)return;
    this.#commitUse(player,slot,this.cooldown(player,TOOL_GRIPS[slot-1].cooldown));
    let direction=aim;
    if(Array.isArray(data.rayOrigin) && data.rayOrigin.length===3 && data.rayOrigin.every(Number.isFinite)
      && length(sub(data.rayOrigin,add(p,[0,4.5,0])))<=165){
      const cameraHit=this.physics.world.castRay(new this.physics.R.Ray(vec(data.rayOrigin),vec(aim)),1000,true,undefined,undefined,undefined,player.actor.body,weaponTarget);
      const target=add(data.rayOrigin,mul(aim,cameraHit?.timeOfImpact??1000));
      const fromMuzzle=sub(target,origin);
      if(length(fromMuzzle)>.05)direction=unit(fromMuzzle);
    }
    const projectile={id:++this.serial,owner:player.id,kind:slot===1?'rocket':slot===4?'superball':slot===5?'bomb':slot===6?'paintball':'pellet',
      p:origin,v:mul(direction,slot===1?75:slot===4?200:slot===5?0:slot===6?100:95),born:this.time,life:slot===1?6:slot===4?5:slot===6?8:3,bounces:0};
    if(slot===5){projectile.life=3.08493;projectile.tickAt=this.time+.4;projectile.interval=.4;projectile.color='#c4281c';}
    if(slot===6)projectile.color=paintColor();
    if(slot===4) {
      const colors=['#f5cd30','#c4281c','#0d69ac','#4b974b','#da8541','#7b2e8d','#ff98dc','#f2f3f3','#a3a2a5','#1b2a35'];
      projectile.color=colors[Math.floor(Math.random()*colors.length)];
      projectile.damage=55;projectile.touchAt=this.time;projectile.spent=false;
    }
    this.projectiles.set(projectile.id,projectile);
    this.event('projectile',{projectile:this.projectileState(projectile)});
  }

  boombox(player,data) {
    if(player.equipped!==BOOMBOX_SLOT||!canUseBoombox(player.name)||this.time<player.nextBoombox)return;
    player.nextBoombox=this.time+.25;
    if(data.action==='stop'){player.boombox=null;return;}
    if(data.action==='loop'){if(player.boombox&&typeof data.loop==='boolean')player.boombox.loop=data.loop;return;}
    if(data.action==='play'&&isSongId(data.song))player.boombox={song:data.song,loop:data.loop!==false,startedAt:this.time,n:++this.serial};
  }

  drinkCola(player) {
    if(player.equipped!==EPIKCOLA_SLOT||!canUseEpikCola(player.name))return;
    const state=this.#usage(player);
    if(state.cola||this.time<state.ready[EPIKCOLA_SLOT])return;
    state.cola={startedAt:this.time,through:this.time,n:++this.serial};
    state.ready[EPIKCOLA_SLOT]=this.time+COLA_DRINK_SECONDS;
  }

  tickCola(player) {
    const state=this.#usage(player),allowed=canUseEpikCola(player.name);
    if(!allowed&&player.equipped===EPIKCOLA_SLOT)player.equipped=0;
    if(!allowed||player.dead||player.accountPaused||player.equipped!==EPIKCOLA_SLOT){state.cola=null;return;}
    const cola=state.cola;if(!cola)return;
    const end=cola.startedAt+COLA_DRINK_SECONDS,through=Math.min(this.time,end);
    const amount=Math.max(0,through-cola.through)*COLA_HEAL_AMOUNT/COLA_DRINK_SECONDS;
    player.health=Math.min(player.maxHealth,player.health+amount);cola.through=through;
    if(this.time>=end)state.cola=null;
  }

  projectileState(p) {return {id:p.id,owner:p.owner,kind:p.kind,p:p.p,v:p.v,...(p.color?{color:p.color}:{})};}

  damage(player,amount,source,impulse=[0,0,0]) {
    if(player.dead||player.accountPaused||this.time<player.protectedUntil)return false;
    player.health=Math.max(0,player.health-amount);
    player.hurtAt=this.time;
    if(player.health===0)this.kill(player,source,impulse);
    return true;
  }

  kill(player,source=null,impulse=[0,0,0]) {
    if(player.dead||player.accountPaused)return;
    player.dead=true;player.health=0;player.wipeouts++;player.boombox=null;this.#usage(player).cola=null;
    player.respawnAt=this.time+5;
    const killer=this.players.get(source);
    if(killer&&killer!==player)killer.kos++;
    this.onDeath(player,killer&&killer!==player?killer:null);
    const velocity=player.actor.velocity||{x:0,y:0,z:0};
    const v=[velocity.x,velocity.y,velocity.z];
    this.physics.setDead(player.actor,true);
    const q=player.actor.body.rotation();
    this.event('death',{id:player.id,p:point(player.actor.body),q:[q.x,q.y,q.z,q.w],v,impulse});
  }

  respawn(player) {
    player.dead=false;player.health=player.maxHealth=100;this.#usage(player).cola=null;
    player.team=null;player.equipped=0;player.grabbed=null;player.paintColor=null;player.protectedUntil=this.time+10;
    this.physics.place(player.actor,this.physics.spawn());player.actor.revision++;
    this.event('respawn',{id:player.id});
  }

  explode(projectile,p,direct=null) {
    const radius=12;
    if(this.physics.engine==='openrbx-2007'){
      this.physics.explode(p,radius,projectile);
      return;
    }
    for(const target of this.players.values()) {
      if(target.dead)continue;
      const center=add(point(target.actor.body),[0,3,0]),delta=sub(center,p),d=length(delta);
      if(d>radius)continue;
      let damage=target.id===direct?100:Math.round(100*(1-d/radius));
      if(d>.01) {
        const hit=this.physics.ray(vec(add(p,mul(unit(delta),.08))),vec(unit(delta)),d-.08,null,
          c=>!!c.userData?.map);
        if(hit&&hit.timeOfImpact<d-.5)damage*=.2;
      }
      const strength=Math.max(0,1-d/radius);
      const impulse=add(mul(unit(delta),35*strength),[0,20*strength,0]);
      if(damage>0 && this.damage(target,damage,projectile.owner,impulse) && !target.dead)
        this.physics.launch(target.actor,vec(impulse));
    }
    this.physics.parts.blast(p,radius);
    this.event('explosion',{p,radius,projectile:projectile.id});
  }

  stepProjectile(projectile) {
    if(this.time-projectile.born>projectile.life) {
      if(projectile.kind==='bomb')this.explode(projectile,projectile.p);
      this.projectiles.delete(projectile.id);this.event('remove-projectile',{id:projectile.id});return;
    }
    if(projectile.kind==='bomb'&&this.time>=projectile.tickAt){
      projectile.interval*=.9;projectile.tickAt=this.time+projectile.interval;
      projectile.color=projectile.color==='#c4281c'?'#1b2a35':'#c4281c';
      this.event('bomb-tick',{projectile:this.projectileState(projectile)});
    }
    if(projectile.kind!=='rocket')projectile.v[1]-=(projectile.kind==='paintball'?106.2:196.2)*STEP;
    const delta=mul(projectile.v,STEP),distance=length(delta),dir=unit(delta);
    const owner=this.players.get(projectile.owner)?.actor;
    const R=this.physics.R;
    const rocket=projectile.kind==='rocket';
    const superball=projectile.kind==='superball';
    const start=projectile.p;
    const travel=rocket?add(delta,mul(dir,2)):delta;
    const shape=new R.Ball(rocket||projectile.kind==='paintball'?.5:1);
    const hit=this.physics.world.castShape(vec(start),{x:0,y:0,z:0,w:1},vec(travel),shape,0,1,true,
      undefined,undefined,undefined,owner?.body,weaponTarget);
    if(hit) {
      const at=add(start,mul(travel,Math.max(0,hit.time_of_impact)));
      const victim=this.players.get(hit.collider?.userData?.player);
      if(rocket) {
        this.explode(projectile,at,victim?.id);this.projectiles.delete(projectile.id);
      } else if(projectile.kind==='paintball') {
        if(victim){this.damage(victim,2,projectile.owner);victim.paintColor=projectile.color;}
        const id=hit.collider?.userData?.part,part=this.physics.map.parts[id];
        if(part&&part.s.reduce((a,b)=>a*b,1)<240)this.physics.parts.paint(id,projectile.color);
        this.event('paint-splat',{p:at,color:projectile.color});
        this.projectiles.delete(projectile.id);this.event('remove-projectile',{id:projectile.id});
      } else if(projectile.kind==='bomb') {
        const n=hit.normal1,normal=unit([n.x,n.y,n.z]);
        const dot=projectile.v.reduce((sum,v,i)=>sum+v*normal[i],0);
        projectile.v=mul(sub(projectile.v,mul(normal,1.2*dot)),.65);
        projectile.p=add(at,mul(normal,.05));
      } else if(superball) {
        const n=hit.normal1,normal=unit([n.x,n.y,n.z]);
        const dot=projectile.v.reduce((sum,v,i)=>sum+v*normal[i],0);
        if(dot<0)projectile.v=sub(projectile.v,mul(normal,2*dot));
        projectile.p=add(at,mul(normal,.035));
        let boing=false;
        if(!projectile.spent&&this.time>=projectile.touchAt) {
          boing=true;projectile.touchAt=this.time+.1;
          if(victim) {
            this.damage(victim,projectile.damage,projectile.owner,mul(dir,12));
            projectile.spent=true;
          } else {
            projectile.damage/=2;projectile.spent=projectile.damage<2;
          }
        }
        projectile.bounces++;
        const id=hit.collider?.userData?.part;
        if(Number.isInteger(id))this.physics.parts.push(id,dir[0],dir[2]);
        this.event('bounce',{projectile:this.projectileState(projectile),sound:boing?'boing':null});
      } else {
        if(victim) {
          this.damage(victim,8/2**projectile.bounces,projectile.owner,mul(dir,4));
          this.projectiles.delete(projectile.id);this.event('remove-projectile',{id:projectile.id});
        } else if(projectile.bounces++>=2) {
          this.projectiles.delete(projectile.id);this.event('remove-projectile',{id:projectile.id});
        } else {
          const n=hit.normal1,normal=[n.x,n.y,n.z];
          const dot=projectile.v.reduce((s,v,i)=>s+v*normal[i],0);
          projectile.v=mul(sub(projectile.v,mul(normal,2*dot)),.55);
          projectile.p=add(at,mul(normal,.035));
          const id=hit.collider?.userData?.part;
          if(Number.isInteger(id))this.physics.parts.push(id,dir[0],dir[2]);
          this.event('bounce',{projectile:this.projectileState(projectile)});
        }
      }
    } else projectile.p=add(projectile.p,delta);
  }

  touches(player,part,padding=.85) {
    const pos=point(player.actor.body),q=part.q,p=sub(add(pos,[0,2.5,0]),part.p);
    const x=-q[0],y=-q[1],z=-q[2],w=q[3];
    const tx=2*(y*p[2]-z*p[1]),ty=2*(z*p[0]-x*p[2]),tz=2*(x*p[1]-y*p[0]);
    const local=[p[0]+w*tx+y*tz-z*ty,p[1]+w*ty+z*tx-x*tz,p[2]+w*tz+x*ty-y*tx];
    return Math.abs(local[0])<=part.s[0]/2+padding&&Math.abs(local[1])<=part.s[1]/2+2.6&&Math.abs(local[2])<=part.s[2]/2+padding;
  }

  swordContact(player,lunge=false) {
    if(player.dead||player.equipped!==2||!this.tools.includes(2))return;
    const state=this.#usage(player),actor=player.actor,yaw=actor.yaw;
    const f=[Math.sin(yaw),0,Math.cos(yaw)],r=[Math.cos(yaw),0,-Math.sin(yaw)];
    const hand=add(add(point(actor.body),[-1.65*r[0],3.15,-1.65*r[2]]),mul(f,.4));
    const reach=lunge?6.2:3.8;
    const hit=this.physics.world.castShape(vec(hand),{x:0,y:0,z:0,w:1},vec(mul(f,reach)),new this.physics.R.Ball(.48),0,1,true,
      undefined,undefined,undefined,actor.body,weaponTarget);
    const victim=this.players.get(hit?.collider?.userData?.player);
    if(!victim||victim.dead||!this.place.classic.canDamage(victim)||(state.contacts.get(victim)??-Infinity)>this.time)return;
    const swinging=this.time-state.swordAt<.3;
    if(this.damage(victim,lunge?(this.physics.map.gameId==='fencing'?35:30):swinging?10:5,player.id,mul(f,lunge?22:8)))
      state.contacts.set(victim,this.time+.45);
  }

  behaviors() {
    const parts=this.physics.map.parts;
    for(const player of this.players.values()) {
      if(player.dead)continue;
      for(let id=0;id<parts.length;id++) {
        const part=parts[id];
        if(!part.behavior||this.physics.parts.changed.get(id)?.gone)continue;
        if(part.behavior==='jumpPad'&&this.time>=player.jumpPadAt&&this.touches(player,part,.3)) {
          const p=point(player.actor.body);
          if(p[1]<part.p[1]||player.actor.vy>20)continue;
          player.actor.vy=200;player.actor.grounded=false;player.actor.lastGround=-100;
          player.actor.stepTarget=null;player.jumpPadAt=this.time+.7;
          this.event('launch',{id:player.id,vy:200});
        } else if(part.behavior==='armor'&&player.maxHealth===100&&this.touches(player,part)) {
          player.maxHealth=player.health=200;this.physics.parts.hide(id);
          this.event('armor',{id:player.id,part:id});
        }
      }
      if(this.time>=player.portalAt&&this.portals.length>1) {
        const i=this.portals.findIndex(p=>this.touches(player,p,.2));
        if(i!==-1) {
          const to=this.portals[(i+1)%this.portals.length];
          this.physics.place(player.actor,add(to.p,[0,2.5,4]));player.actor.revision++;
          player.portalAt=this.time+4;this.event('teleport',{id:player.id});
        }
      }
      if(this.time-(player.hurtAt||0)>8&&player.health<player.maxHealth)player.health=Math.min(player.maxHealth,player.health+1/12);
    }
    for(const beacon of this.beacons) {
      const centerId=beacon.ids.find(id=>parts[id].name==='Center'),base=parts[centerId];
      if(!base)continue;
      const center={...base,p:add(base.p,[0,beacon.height,0])};
      for(const player of this.players.values()) {
        if(player.dead||!this.touches(player,center,1.3))continue;
        if(player.team&&player.team!==base.color) {this.damage(player,200,null);continue;}
        player.team=base.color;
        if(this.time>=beacon.healAt){player.health=Math.min(player.maxHealth,player.health+50);beacon.healAt=this.time+5;}
        beacon.until=this.time+2;
      }
      const old=beacon.height;
      beacon.height=clamp(beacon.height+(this.time<beacon.until?10:-2)/12,0,20);
      if(beacon.height!==old)for(const id of beacon.ids)this.physics.parts.setKinematic(id,add(parts[id].p,[0,beacon.height,0]));
    }
  }

  reset() {
    this.physics.parts.reset();this.projectiles.clear();this.epoch++;
    this.nextReset=this.clock()+600;
    this.beacons.forEach(b=>{b.height=0;b.until=0;b.healAt=0;});
    for(const player of this.players.values()) {
      if(!player.dead){this.physics.place(player.actor,this.physics.spawn());player.actor.revision++;}
    }
    this.event('map-reset',{epoch:this.epoch});
  }

  tick() {
    this.time=this.physics.time;
    if(!this.physics.map.gameId||this.physics.map.gameId==='crossroads')if(this.clock()>=this.nextReset)this.reset();
    this.place.tick();
    for(const [id,expires] of this.temporary)if(this.time>=expires){this.physics.parts.hide(id);this.temporary.delete(id);}
    for(const p of this.players.values())if(p.dead&&this.time>=p.respawnAt)this.respawn(p);
    for(const e of this.physics.events)if(e.name==='void') {
      const p=this.players.get(e.id);if(p)this.kill(p);
    }
    for(const p of this.players.values()){
      this.tickCola(p);
      if(p.equipped===2 && Math.round(this.time/STEP)%3===0)
        this.swordContact(p,this.#usage(p).swordAction==='lunge'&&this.time-this.#usage(p).swordAt<.3);
    }
    for(const p of this.projectiles.values())this.stepProjectile(p);
    if(Math.round(this.time/STEP)%5===0)this.behaviors();
  }
}
