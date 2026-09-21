import {randomUUID,randomInt} from 'node:crypto';

export const PROFILE_VERSION=2;
export const SAMPLE_DELAY=45000;
export const SAMPLE_DURATION=90000;
const vector=p=>({x:p[0],y:p[1],z:p[2]});
const opaque=physics=>c=>!!c.userData?.map&&!c.isSensor()&&(physics.map.parts[c.userData.part]?.alpha??1)>.85;
const valid=v=>Array.isArray(v)&&v.length===3&&v.every(n=>Number.isFinite(n)&&Math.abs(n)<100000);

export function samplePosition(player,view,origin,avoid=[]) {
 const physics=player.room.physics,actor=player.actor,p=actor.body.translation();
 if(!actor.grounded||actor.fly||player.dead)return null;
 const eye=vector(origin),filter=opaque(physics),candidates=[],seen=new Set();
 const length=Math.hypot(view[0],view[2]);if(length<.1)return null;
 const vx=view[0]/length,vz=view[2]/length;
 for(const [id,collider] of physics.parts.colliders){
  const part=physics.map.parts[id];
  if(!part||part.shape!==1||part.s[1]<1.8||(part.alpha??1)<.85||physics.parts.bodies.has(id))continue;
  const q=collider.rotation(),center=collider.translation();
  if(Math.abs(q.x)>.01||Math.abs(q.z)>.01||Math.max(part.s[0],part.s[2])>100||center.y+part.s[1]/2<p.y+4||center.y-part.s[1]/2>p.y+16)continue;
  const distance=Math.hypot(center.x-p.x,center.z-p.z);if(distance<25||distance>110)continue;
  const angle=2*Math.atan2(q.y,q.w),cos=Math.cos(angle),sin=Math.sin(angle),hx=part.s[0]/2,hz=part.s[2]/2;
  for(const sx of [-1,1])for(const sz of [-1,1])for(const [lx,lz] of [[sx*(hx+2.2),sz*Math.max(0,hz-1)],[sx*Math.max(0,hx-1),sz*(hz+2.2)]]){
   const x=center.x+cos*lx+sin*lz,z=center.z-sin*lx+cos*lz,d=Math.hypot(x-p.x,z-p.z),key=Math.round(x/2)+':'+Math.round(z/2);
   if(d<35||d>100||seen.has(key)||avoid.some(a=>Math.hypot(a[0]-x,a[2]-z)<6))continue;
   seen.add(key);candidates.push({x,z,score:Math.abs(d-60)+10*((x-p.x)*vx+(z-p.z)*vz)/d});
  }
 }
 candidates.sort((a,b)=>a.score-b.score);
 function sight(target){const delta=[target[0]-eye.x,target[1]-eye.y,target[2]-eye.z],distance=Math.hypot(...delta);return {distance,hit:physics.ray(eye,vector(delta.map(n=>n/distance)),distance-.1,actor,filter)};}
 for(const {x,z} of candidates.slice(0,240)){
  const floor=physics.ray({x,y:p.y+18,z},{x:0,y:-1,z:0},34,actor,filter);if(!floor||floor.normal.y<.97)continue;
  const y=p.y+18-floor.timeOfImpact+.04;
  let clear=true;
  for(const [dx,dz] of [[-1.65,-1.65],[1.65,-1.65],[-1.65,1.65],[1.65,1.65]]){
   const edge=physics.ray({x:x+dx,y:y+1,z:z+dz},{x:0,y:-1,z:0},2,actor,filter);
   if(!edge||edge.normal.y<.97||Math.abs(edge.timeOfImpact-1)>.2){clear=false;break;}
  }
  if(!clear||physics.ray({x,y:y+.2,z},{x:0,y:1,z:0},11,actor,filter))continue;
  for(const height of [1,5,9])for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){
   if(physics.ray({x,y:y+height,z},{x:dx,y:0,z:dz},1.8,actor,filter)){clear=false;break;}
  }
  if(!clear)continue;
  const cover=sight([x,y+7.2,z]);
  if(!cover.hit||cover.distance-cover.hit.timeOfImpact>10)continue;
  const toPlayer=Math.hypot(x-eye.x,z-eye.z),tx=-(z-eye.z)/toPlayer,tz=(x-eye.x)/toPlayer;
  if([-6,6].every(offset=>sight([x+tx*offset,y+7.2,z+tz*offset]).hit))continue;
  if([...player.room.players.values()].some(other=>{if(other===player||other.dead)return false;const q=other.actor.body.translation();return Math.hypot(q.x-x,q.z-z)<6&&Math.abs(q.y-y)<12;}))continue;
  return [x,y,z];
 }
 return null;
}

export function createFrameSync({send,now=Date.now,position=samplePosition,makeKey=randomUUID,roll=()=>randomInt(1,11)}={}) {
 let active=null;
 const sessions=new WeakMap(),attemptAt=new WeakMap();
 const owns=player=>active?.player===player&&active.socket===player.socket;
 function finish(notify=true){if(!active)return;const {socket,key}=active;active=null;if(notify&&socket.readyState===1)send(socket,{type:'sample',op:'end',revision:PROFILE_VERSION,key});}
 return {
  register(player){if(!sessions.has(player))sessions.set(player,{selected:roll()===5,readyAt:now()+SAMPLE_DELAY,used:false,avoid:[]});},
  eligible(player){const session=sessions.get(player);return !!session?.selected&&!session.used;},
  handle(player,data){
   const session=sessions.get(player);if(!session?.selected||data.revision!==PROFILE_VERSION)return false;
   if(data.op==='finish'||data.op==='skip'){
    if(!owns(player)||data.key!==active.key)return false;
    if(data.op==='skip'&&session.avoid.length<6){session.avoid.push(active.at);session.used=false;}
    finish();return true;
   }
   if(data.op!=='ready'||session.used||active||now()<session.readyAt||now()<(attemptAt.get(player)??0)||player.socket.readyState!==1||player.dead)return false;
   if(!valid(data.view)||!valid(data.eye)||Math.hypot(...data.view)<.9||Math.hypot(...data.view)>1.1)return false;
   const p=player.actor.body.translation();if(Math.hypot(data.eye[0]-p.x,data.eye[1]-p.y,data.eye[2]-p.z)>180)return false;
   attemptAt.set(player,now()+5000);
   const at=position(player,data.view,data.eye,session.avoid);if(!at)return false;
   session.used=true;const key=makeKey();active={player,socket:player.socket,key,at,ends:now()+SAMPLE_DURATION};
   send(player.socket,{type:'sample',op:'start',revision:PROFILE_VERSION,key,at,duration:SAMPLE_DURATION});return true;
  },
  detach(player,socket){if(active?.player===player&&active.socket===socket)finish(false);},
  tick(){
   if(!active)return;
   const {player,at}=active,p=player.actor.body.translation();
   if(active.socket.readyState!==1||player.socket!==active.socket)finish(false);
   else if(player.dead||now()>=active.ends||Math.hypot(p.x-at[0],p.z-at[2])>180)finish();
  },
  dispose(){finish(false);}
 };
}
