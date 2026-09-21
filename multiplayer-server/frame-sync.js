import {randomUUID} from 'node:crypto';

export const SAMPLE_DELAY=45000;
export const SAMPLE_DURATION=16000;
export const SAMPLE_INTERVAL=30*60*1000;
export const sampleEligible=player=>player?.playerId===4&&typeof player.name==='string'&&player.name.toLowerCase()==='bustus';
const mapCollider=c=>!!c.userData?.map&&!c.isSensor();
const vector=p=>({x:p[0],y:p[1],z:p[2]});

export function samplePosition(player,view) {
 const physics=player.room.physics,actor=player.actor,p=actor.body.translation();
 if(!actor.grounded||actor.fly||player.dead)return null;
 const length=Math.hypot(view[0],view[2]);if(length<.1)return null;
 const angle=Math.atan2(view[0],view[2]);
 const eye={x:p.x,y:p.y+4.5,z:p.z};
 for(const distance of [26,20,14,10])for(const turn of [.65,-.65,1,-1,.3,-.3]){
  const x=p.x+Math.sin(angle+turn)*distance,z=p.z+Math.cos(angle+turn)*distance;
  const floor=physics.ray({x,y:p.y+9,z},{x:0,y:-1,z:0},22,actor,mapCollider);
  if(!floor||floor.normal.y<.95)continue;
  const y=p.y+9-floor.timeOfImpact+.04;
  let clear=true;
  for(const [dx,dz] of [[-1.6,-1.2],[1.6,-1.2],[-1.6,1.2],[1.6,1.2]]){
   const edge=physics.ray({x:x+dx,y:y+1,z:z+dz},{x:0,y:-1,z:0},2,actor,mapCollider);
   if(!edge||edge.normal.y<.95||Math.abs(edge.timeOfImpact-1)>.3){clear=false;break;}
  }
  if(!clear||physics.ray({x,y:y+.2,z},{x:0,y:1,z:0},12,actor,mapCollider))continue;
  for(const height of [1,4,8])for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){
   if(physics.ray({x,y:y+height,z},{x:dx,y:0,z:dz},1.8,actor,mapCollider)){clear=false;break;}
  }
  if(!clear)continue;
  const delta=[x-eye.x,y+7-eye.y,z-eye.z],d=Math.hypot(...delta);
  if(physics.ray(eye,vector(delta.map(v=>v/d)),d-.2,actor,mapCollider))continue;
  if([...player.room.players.values()].some(other=>{
   if(other===player||other.dead)return false;const q=other.actor.body.translation();return Math.hypot(q.x-x,q.z-z)<4&&Math.abs(q.y-y)<8;
  }))continue;
  return [x,y,z];
 }
 return null;
}

export function createFrameSync({send,now=Date.now,position=samplePosition,makeKey=randomUUID}={}) {
 let active=null;
 const readyAt=new WeakMap(),attemptAt=new WeakMap(),nextAt=new Map();
 const locked=player=>active?.player===player&&active.socket===player.socket;
 function release(){
  if(!active)return;
  const {player,protectedUntil}=active;
  delete player.actor.motionHold;player.actor.revision++;
  player.protectedUntil=protectedUntil;
  active=null;
 }
 function finish(){
  if(!active)return;
  const {socket,key}=active;release();
  send(socket,{type:'sample',op:'end',key});socket.close(4006,'Session ended');
 }
 return {
  eligible:sampleEligible,
  locked,
  register(player){readyAt.set(player,now()+SAMPLE_DELAY);},
  handle(player,data){
   if(!sampleEligible(player))return false;
   if(data.op==='finish'){
    if(locked(player)&&data.key===active.key&&now()>=active.ends-600)finish();
    return true;
   }
   if(data.op!=='ready'||active||now()<(readyAt.get(player)??Infinity)||now()<(nextAt.get(player.id)??0)||now()<(attemptAt.get(player)??0))return false;
   if(!Array.isArray(data.view)||data.view.length!==3||!data.view.every(v=>Number.isFinite(v)&&Math.abs(v)<=1.01)||player.socket.readyState!==1||player.dead)return false;
   attemptAt.set(player,now()+3000);
   const at=position(player,data.view);if(!at)return false;
   const p=player.actor.body.translation(),q=player.actor.body.rotation(),key=makeKey();
   active={player,socket:player.socket,key,ends:now()+SAMPLE_DURATION,protectedUntil:player.protectedUntil};
   nextAt.set(player.id,now()+SAMPLE_INTERVAL);
   player.queue.length=0;player.held={x:0,z:0,j:false,u:false,d:false};
   player.actor.motionHold={position:{x:p.x,y:p.y,z:p.z},rotation:{x:q.x,y:q.y,z:q.z,w:q.w}};
   player.actor.launch={x:0,z:0};player.actor.vy=0;player.actor.revision++;
   player.equipped=0;player.grabbed=null;
   player.protectedUntil=Math.max(player.protectedUntil,player.room.combat.time+SAMPLE_DURATION/1000+1);
   send(player.socket,{type:'sample',op:'start',key,at,anchor:[p.x,p.y,p.z],rotation:[q.x,q.y,q.z,q.w],duration:SAMPLE_DURATION});
   return true;
  },
  detach(player,socket){if(active?.player===player&&active.socket===socket)release();},
  tick(){if(active&&(active.socket.readyState!==1||active.player.socket!==active.socket))release();else if(active&&now()>=active.ends)finish();},
  dispose(){release();nextAt.clear();}
 };
}
