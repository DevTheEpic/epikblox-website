// Headless simulation. Uses the same Rapier controller as the authoritative server.
// No DOM, canvas, browser renderer, or alternate movement constants.
import {Physics as BasePhysics, STEP, VERSION} from '../../multiplayer-server/physics.js';
import {Vector3} from 'three';
import {TOOL_GRIPS} from '../../multiplayer-server/weapon-grips.js';
import {createCameraObstruction} from '../../epikblox-blank/public/camera-obstruction.js';
import {installHumanoidPhysics104} from '../../epikblox-blank/public/humanoid104.js';
const Physics=installHumanoidPhysics104(BasePhysics);
export {STEP, VERSION};
const vector = (a,n=3) => Array.isArray(a)&&a.length===n&&a.every(Number.isFinite);
export class Session {
  constructor(R,map,{send=()=>true,emit=()=>{},offline=false,now=()=>performance.now()}={}) {
    this.physics=new Physics(R,map,{authoritative:offline});
    this.send=send;this.emit=emit;this.now=now;this.offline=offline;
    this.players=new Map();this.history=new Map();this.pending=[];
    this.sequence=0;this.revision=0;this.equipSeq=0;this.lastAck=0;
    this.projectiles=new Map();this.partChanges=new Map();this.events=[];
    this.control={x:0,z:0,j:false,u:false,d:false};this.controlAt=0;
    this.joined=false;this.lastPacket=now();this.accumulator=0;this.lastSend=0;
    this.resolveCamera=createCameraObstruction(this.physics);
    if(offline)this.receive({type:'welcome',version:VERSION,gameId:map.gameId,id:'local',world:{epoch:1,parts:[]},players:[{id:'local',name:'Local physics test',p:this.physics.spawn(),q:[0,0,0,1],v:[0,0,0],revision:0,health:100,maxHealth:100}]});
  }
  receive(m) {
    if(!m||typeof m!=='object')return;
    this.lastPacket=this.now();
    if(m.type==='welcome') {
      if(this.joined||m.version!==VERSION||m.gameId!==this.physics.map.gameId||!Array.isArray(m.players)||!m.players.some(p=>p.id===m.id&&vector(p.p)))throw Error('Game server returned an incompatible session.');
      this.id=m.id;this.admin=m.admin===true;this.joined=true;
      this.mine=this.physics.add(m.id);this.world(m.world,true);
      for(const p of m.players)this.player(p,true);
      this.emit({type:'joined',id:m.id,gameId:m.gameId,serverId:m.serverId});
    } else if(m.type==='queued'){this.emit({type:'queued',position:m.position,serverId:m.serverId});}
    else if(m.type==='world'&&this.joined) {
      this.world(m);
      const seen=new Set();
      for(const p of m.players||[]){seen.add(p.id);this.player(p);}
      for(const id of this.players.keys())if(id!==this.id&&!seen.has(id)){this.players.delete(id);this.physics.remove(id);}
    } else if(m.type==='join'&&this.joined)this.player(m.player,true);
    else if(m.type==='leave'){this.players.delete(m.id);this.physics.remove(m.id);}
    else if(m.type==='combat') {
      if(m.projectile?.id)this.projectiles.set(m.projectile.id,m.projectile);
      if(m.op==='remove-projectile')this.projectiles.delete(m.id);
      if(m.op==='explosion')this.projectiles.delete(m.projectile);
      this.event(m);
    } else if(['chat','safechat','chat-error','chat-command','admin','error'].includes(m.type))this.event(m);
  }
  event(m){this.events.push(m);if(this.events.length>64)this.events.shift();}
  world(m,initial=false) {
    if(!m)return;
    if(initial||m.epoch!==undefined&&m.epoch!==this.epoch){this.physics.parts.reset();this.partChanges.clear();this.projectiles.clear();this.emit({type:'world-reset'});}
    this.epoch=m.epoch??this.epoch;this.clockHour=m.clockHour??14;this.hint=m.hint??'';
    if(Array.isArray(m.parts)){this.physics.parts.apply(m.parts);for(const p of m.parts)this.partChanges.set(p.id,p);}
    if(Array.isArray(m.projectiles))this.projectiles=new Map(m.projectiles.map(p=>[p.id,p]));
  }
  player(p,force=false) {
    if(!p||typeof p.id!=='string'||!vector(p.p)||!vector(p.q,4))return;
    const old=this.players.get(p.id),samples=old?.samples||[];
    const data={...old,...p,samples};this.players.set(p.id,data);
    if(p.id!==this.id){samples.push({at:this.now(),p:p.p,q:p.q});if(samples.length>12)samples.shift();this.physics.proxy(p.id,p.p,p.q);const actor=this.physics.players.get(p.id);if(vector(p.v))actor.velocity={x:p.v[0],y:p.v[1],z:p.v[2]};return;}
    const a=this.mine;this.physics.setDead(a,!!p.dead);a.humanoid.ApplySnapshot(p);a.humanoid.Equip(p.equipped||0);
    this.lastAck=Math.max(this.lastAck,p.ack||0);
    if(force||p.revision!==this.revision) {
      this.physics.place(a,p.p,p.q);this.physics.setDead(a,!!p.dead);
      a.vy=vector(p.v)?p.v[1]:0;a.fly=p.fly===true;
      a.launch={x:vector(p.l,2)?p.l[0]:0,z:vector(p.l,2)?p.l[1]:0};
      this.history.clear();this.pending=[];this.revision=p.revision??0;this.lastAck=this.sequence;
      this.control.j=false;return;
    }
    const predicted=this.history.get(p.ack);
    if(predicted){const desired=vector(p.ackPosition)?p.ackPosition:p.p;const delta=desired.map((v,i)=>v-predicted[i]),len=Math.hypot(...delta);
      if(len>.03){const scale=Math.min(1,.75/len),actual=this.physics.correct(a,{x:delta[0]*scale,y:delta[1]*scale,z:delta[2]*scale});for(const point of this.history.values()){point[0]+=actual.x;point[1]+=actual.y;point[2]+=actual.z;}}
      for(const n of this.history.keys())if(n<=p.ack)this.history.delete(n);
    }
  }
  input(c) {
    if(!c||!Number.isFinite(c.x)||!Number.isFinite(c.z))return;
    const length=Math.max(1,Math.hypot(c.x,c.z));
    this.control=c.active===false?{x:0,z:0,j:false,u:false,d:false}:{x:c.x/length,z:c.z/length,j:this.control.j||c.j===true,u:c.u===true,d:c.d===true};
    if(Number.isFinite(c.lookYaw))this.control.lookYaw=c.lookYaw;
    this.controlAt=this.now();
    if(Number.isFinite(c.yaw)&&Number.isFinite(c.pitch))this.view={yaw:c.yaw,pitch:Math.max(-1.45,Math.min(1.45,c.pitch)),distance:Math.max(0,Math.min(40,Number(c.distance)||0))};
  }
  advance(dt) {
    if(!this.joined)return;
    this.accumulator+=Math.min(.1,Math.max(0,dt));
    while(this.accumulator>=STEP){
      this.accumulator-=STEP;
      const status=this.players.get(this.id);
      const active=this.now()-this.controlAt<250&&!status?.accountPaused&&!status?.dead;
      const input=active?{...this.control}:{x:0,z:0,j:false,u:false,d:false};
      this.control.j=false;const frame={...input,n:++this.sequence};
      this.physics.input(this.mine,frame);this.physics.step();
      this.history.set(frame.n,this.physics.snapshot(this.mine).p);
      if(!this.offline)this.pending.push(frame);
      if(this.history.size>1024)this.history.delete(this.history.keys().next().value);
      for(const e of this.physics.events)if(e.id===this.id&&e.name!=='void')this.event({type:'sound',...e});
      if(this.offline&&this.physics.events.some(e=>e.name==='void'))this.physics.place(this.mine,this.physics.spawn());
      if(this.pending.length>120||!this.offline&&this.sequence-this.lastAck>900)throw Error('Connection stalled. Reconnect to request a fresh game ticket.');
    }
    if(this.now()-this.lastSend>=45){while(this.pending.length){const frames=this.pending.slice(0,6);if(!this.send({type:'input',revision:this.revision,frames}))break;this.pending.splice(0,frames.length);}this.lastSend=this.now();}
  }
  action(m) {
    if(!this.joined||this.offline||this.players.get(this.id)?.accountPaused)return false;
    if(m.type==='tool'&&m.op==='equip'){if(!Number.isInteger(m.slot)||m.slot<0||m.slot>12)return false;m={type:'tool',op:'equip',slot:m.slot,equipSeq:++this.equipSeq};}
    else if(m.type==='tool'&&m.op==='use'){
      if(!vector(m.aim)||Math.hypot(...m.aim)<.5)return false;
      const n=Math.hypot(...m.aim),direction=m.aim.map(v=>v/n);let aim=direction,target;
      if(vector(m.rayOrigin)){
        const origin=new Vector3(...m.rayOrigin),ray=new Vector3(...direction),hit=this.physics.ray(origin,ray,500,this.mine,c=>!c.isSensor());
        target=origin.clone().addScaledVector(ray,hit?hit.timeOfImpact:400);
        const p=this.physics.snapshot(this.mine).p,slot=this.players.get(this.id)?.equipped,offset=TOOL_GRIPS[slot-1]?.origin;
        if(offset){const y=this.mine.yaw,c=Math.cos(y),s=Math.sin(y),muzzle=new Vector3(p[0]+offset[0]*c+offset[2]*s,p[1]+offset[1],p[2]+offset[2]*c-offset[0]*s);const shot=target.clone().sub(muzzle);aim=shot.dot(ray)>.05?shot.normalize().toArray():direction;}
      }
      m={type:'tool',op:'use',aim,...(target?{target:target.toArray()}:vector(m.target)?{target:m.target}:{})};
    } else if(m.type==='chat'){if(typeof m.text!=='string'||m.text.length>160)return false;m={type:'chat',text:m.text};}
    else if(!['safechat','admin'].includes(m.type)&&!(m.type==='tool'&&['reset','cola','boombox'].includes(m.op)))return false;
    // Permissions, cooldowns, damage, moderation and game-specific tool lists stay authoritative.
    return this.send(m);
  }
  snapshot() {
    if(!this.joined)return null;
    const time=this.now()-100,players=[];
    for(const [id,p] of this.players){const {samples,...status}=p;let position=p.p,rotation=p.q;
      if(id===this.id){players.push({...status,...this.physics.snapshot(this.mine),animation:this.mine.humanoid.AnimationState(this.mine)});continue;}
      if(samples.length){let a=samples[0],b=a;for(const s of samples){if(s.at<=time)a=s;else{b=s;break;}b=s;}const t=a===b?0:Math.max(0,Math.min(1,(time-a.at)/(b.at-a.at)));position=a.p.map((v,i)=>v+(b.p[i]-v)*t);const sign=a.q.reduce((s,v,i)=>s+v*b.q[i],0)<0?-1:1;rotation=a.q.map((v,i)=>v+(b.q[i]*sign-v)*t);}
      players.push({...status,p:position,q:rotation});
    }
    const parts=[...this.partChanges.values()];this.partChanges.clear();
    let camera=null;
    if(this.view){const {yaw,pitch,distance}=this.view,p=this.physics.snapshot(this.mine).p,head=new Vector3(p[0],p[1]+5,p[2]),forward=new Vector3(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),-Math.cos(yaw)*Math.cos(pitch)),out=new Vector3();this.resolveCamera(head,head.clone().addScaledVector(forward,-distance),out);camera=out.toArray();}
    return {type:'state',id:this.id,revision:this.revision,sequence:this.sequence,ack:this.lastAck,players,parts,projectiles:[...this.projectiles.values()],events:this.events.splice(0),clockHour:this.clockHour,hint:this.hint,camera};
  }
  close(){this.joined=false;this.physics.dispose();}
}
