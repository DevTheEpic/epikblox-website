import {Classic2008} from './classic-2008-behaviors.js';
import {TeapotsOfDoom} from './teapots-of-doom.js';
// Browser/server equivalents of the preserved scripts in legacy/places.
export class PlaceBehaviors {
  constructor(combat) {
    this.combat=combat;this.physics=combat.physics;this.map=this.physics.map;
    this.classic=new Classic2008(combat);
    this.teapots=new TeapotsOfDoom(combat);
    this.id=this.map.gameId;this.spire=this.map.parts.flatMap((p,i)=>p.group?.startsWith('DoomSpire')?[i]:[]);
    this.moon=this.map.parts.findIndex(p=>p.behavior==='moon');
    this.spirePeriod=this.id==='doomspire'?92:222;
    this.spireHidden=false;this.moonHidden=false;this.moonCycle=-1;this.lastImpact=-1;
  }
  hint() {
    if(this.classic.enabled)return this.classic.hint();
    if(this.teapots.enabled)return this.teapots.hint();
    const time=this.physics.time;
    if(this.id==='moon-falling') {
      if(time%202>=200)return 'Regenerating Moon…';
      const y=this.map.parts[this.moon]?.p[1]-10*(time%202);
      return 'Disaster will strike when the moon hits. Altitude: '+Math.max(0,Math.round(y));
    }
    if(this.id==='doomspire') {
      const elapsed=time%92;
      if(elapsed>=90)return "Rebuilding 'The Doom Spire'…";
      if(elapsed>=80)return 'DoomSpire regenerates in '+Math.ceil(90-elapsed)+' seconds.';
    }
    return '';
  }
  tick() {
    this.classic.tick();
    this.teapots.tick();
    if(!['doomspire','moon-falling'].includes(this.id))return;
    const time=this.physics.time,partWorld=this.physics.parts;
    const hidden=time%this.spirePeriod>=this.spirePeriod-2;
    if(hidden!==this.spireHidden) {
      if(hidden)for(const id of this.spire)partWorld.hide(id);else partWorld.restoreIds(this.spire);
      this.spireHidden=hidden;
    }
    if(this.moon<0)return;
    const cycle=Math.floor(time/202),elapsed=time%202,moon=this.map.parts[this.moon];
    if(cycle!==this.moonCycle){partWorld.restoreIds([this.moon]);this.moonCycle=cycle;this.moonHidden=false;}
    if(elapsed>=200){if(!this.moonHidden)partWorld.hide(this.moon);this.moonHidden=true;return;}
    const p=[moon.p[0],moon.p[1]-10*elapsed,moon.p[2]],radius=moon.s[0]/2;
    partWorld.setKinematic(this.moon,p);
    for(const player of this.combat.players.values()) {
      const at=player.actor.body.translation();
      if(!player.dead&&Math.hypot(at.x-p[0],at.y+3-p[1],at.z-p[2])<radius+2)this.combat.kill(player);
    }
    if(Math.round(time*60)%6)return;
    let impact=false;
    for(let id=0;id<partWorld.originalLength;id++) {
      const part=this.map.parts[id];
      if(id===this.moon||part.anchored||!part.solid||partWorld.changed.get(id)?.gone)continue;
      const body=partWorld.bodies.get(id)?.body;
      const position=body?.translation();
      const at=position?[position.x,position.y,position.z]:part.p;
      if(Math.hypot(at[0]-p[0],at[1]-p[1],at[2]-p[2])<radius+Math.min(8,Math.hypot(...part.s)/2)) {
        const entry=partWorld.activate(id);
        if(entry){entry.body.setLinvel({x:(at[0]-p[0])*.6,y:-35,z:(at[2]-p[2])*.6},true);impact=true;}
      }
    }
    if(impact&&time-this.lastImpact>1){this.lastImpact=time;this.combat.event('moon-impact',{p});}
  }
}
