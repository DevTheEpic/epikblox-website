// Gameplay adapters for the dated archives in legacy/places. Original Lua stays in the source downloads.
const localPoint=(p,part)=>{
 const a=[p.x-part.p[0],p.y+3-part.p[1],p.z-part.p[2]],q=part.q;
 const [x,y,z,w]=[-q[0],-q[1],-q[2],q[3]],[vx,vy,vz]=a;
 const tx=2*(y*vz-z*vy),ty=2*(z*vx-x*vz),tz=2*(x*vy-y*vx);
 return [vx+w*tx+y*tz-z*ty,vy+w*ty+z*tx-x*tz,vz+w*tz+x*ty-y*tx];
};
export function touches(actor,part,margin=.12) {
 const p=localPoint(actor.body.translation(),part);
 const [x,y,z,w]=part.q;
 const vertical=[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)];
 return p.every((v,k)=>Math.abs(v)<=part.s[k]/2+.85+2.15*Math.abs(vertical[k])+margin);
}
export class Classic2008 {
 constructor(combat){
  this.combat=combat;this.physics=combat.physics;this.map=this.physics.map;this.id=this.map.gameId;
  this.enabled=['midnight-sword-fight','fencing','speeding-wall'].includes(this.id);
  this.timers=new Map();this.nextTouch=0;this.wallStart=null;this.wallReturn=null;
  this.interactive=this.map.parts.flatMap((p,id)=>p.behavior?[{...p,id}]:[]);
  this.wall=this.interactive.find(p=>p.behavior==='speeding-wall');
  this.zones=this.map.parts.filter(p=>/^zone[123]$/.test(p.name));
 }
 canDamage(player){
  if(this.id!=='fencing')return true;
  const p=player.actor.body.translation();
  return this.zones.some(z=>Math.abs(p.x-z.p[0])<(z.s[0]+1)/2&&Math.abs(p.z-z.p[2])<(z.s[2]+1)/2);
 }
 hint(){
  if(this.id==='fencing')return 'Equip your sword with 2. Duels count inside the three fencing arenas.';
  if(this.id==='midnight-sword-fight')return 'Watch your footing: the disappearing bridge returns after two seconds.';
  if(this.id==='speeding-wall'){
   if(this.wallStart!==null)return this.physics.time<this.wallStart?'Wall starts in '+Math.ceil(this.wallStart-this.physics.time)+'…':'Take cover!';
   return 'Touch a green button to start the wall. Reach the far end without getting crushed.';
  }
  return '';
 }
 tick(){
  if(!this.enabled)return;
  const time=this.physics.time,world=this.physics.parts;
  for(const [id,timer] of this.timers){
   if(time<timer.at)continue;
   if(timer.kind==='vanish'){world.hide(id);timer.kind='restore';timer.at=time+2;}
   else {world.restoreIds([id]);this.timers.delete(id);}
  }
  if(this.wall&&this.wallStart!==null){
   const elapsed=Math.max(0,time-this.wallStart);
   // Match the original force-driven acceleration with a bounded kinematic sweep.
   const travel=elapsed<2?90*elapsed*elapsed:360*(elapsed-1);
   const x=Math.max(-230,this.wall.p[0]-travel),at=[x,this.wall.p[1],this.wall.p[2]];
   if(elapsed>0)world.setKinematic(this.wall.id,at);
   const current={...this.wall,p:at,s:[this.wall.s[0]+6,...this.wall.s.slice(1)]};
   for(const p of this.combat.players.values())if(!p.dead&&touches(p.actor,current))this.combat.kill(p);
   if(x<=-230&&this.wallReturn===null)this.wallReturn=time+3.5;
   if(this.wallReturn!==null&&time>=this.wallReturn){
    world.restoreIds([this.wall.id,...this.interactive.filter(p=>p.behavior==='wall-button').map(p=>p.id)]);
    this.wallStart=this.wallReturn=null;
   }
  }
  if(time<this.nextTouch)return;this.nextTouch=time+.05;
  for(const player of this.combat.players.values()){
   if(player.dead)continue;
   for(const part of this.interactive){
    if(part.behavior==='speeding-wall'||world.changed.get(part.id)?.gone||!touches(player.actor,part))continue;
    if(part.behavior==='disappearing'&&!this.timers.has(part.id))this.timers.set(part.id,{kind:'vanish',at:time+1});
    if(part.behavior==='heal-pad'&&!this.timers.has(part.id)){
     player.health=player.maxHealth;world.paint(part.id,'#c4281c');this.timers.set(part.id,{kind:'restore',at:(Math.floor(time/30)+1)*30});
    }
    if(part.behavior==='fencing-pad'&&time>=(player.fencingPadAt||0)){
     player.maxHealth=200;player.health=199;player.fencingPadAt=time+.5;
    }
    if(part.behavior==='kill')this.combat.kill(player);
    if(part.behavior==='wall-button'&&this.wallStart===null){
     this.wallStart=time+3;for(const button of this.interactive.filter(p=>p.behavior==='wall-button'))world.paint(button.id,'#c4281c');
    }
    if(part.behavior==='classic-portal'&&time>=player.portalAt){
     const target=this.map.parts.find(p=>p.name===part.portalTarget);
     if(target){player.portalAt=time+3;this.physics.place(player.actor,[target.p[0],target.p[1]+target.s[1]/2+.2,target.p[2]]);player.actor.revision++;}
    }
   }
  }
 }
}
