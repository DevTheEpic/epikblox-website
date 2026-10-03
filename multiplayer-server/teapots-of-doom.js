import {touches} from './classic-2008-behaviors.js';

const GAME_ID='teapots-of-doom';
const START_DIFFICULTY=8;
const MIN_DIFFICULTY=4;
const MAX_DIFFICULTY=60;
const DIFFICULTY_STEP=3;
const DIFFICULTY_DECAY_SECONDS=180;
const TEAPOT_LIFETIME=11;
const TEAPOT_ARM_DELAY=1;
const TEAPOT_SIZE=[12,6,8];
const TEAPOT_HIT_SCALE=.88;
const MAX_TEAPOTS=90;
const TOUCH_INTERVAL=.05;
const ANNOUNCEMENT_SECONDS=3;
const FINISH_DESTINATION=[17.5,38.2,9];
const FINISH_COOLDOWN=3;
const FIRST_WAVE_DELAY=2;
const MAX_SPAWNS_PER_TICK=24;

const randomInt=(min,max)=>min+Math.floor(Math.random()*(max-min+1));
const randomColor=()=>'#'+[0,0,0].map(()=>randomInt(40,255).toString(16).padStart(2,'0')).join('');

const SPAWNERS=[
  {
    position:()=>[-18+randomInt(-4,4),20+randomInt(-4,4),6+randomInt(-40,40)],
    velocity:()=>[randomInt(75,100),randomInt(-100,50),randomInt(-10,10)],
    delay:(index,difficulty)=>index/7/difficulty*10
  },
  {
    position:()=>[-136+randomInt(-4,4),20+randomInt(-4,4),6+randomInt(-6,6)],
    velocity:()=>[randomInt(75,100),randomInt(-100,50),randomInt(-1,1)],
    delay:(index,difficulty)=>index/10/(difficulty/10)
  }
];

export class TeapotsOfDoom {
  constructor(combat) {
    this.combat=combat;
    this.physics=combat.physics;
    this.map=this.physics.map;
    this.enabled=this.map.gameId===GAME_ID;
    this.teapots=new Map();
    this.zones=this.map.parts.flatMap((part,id)=>part.behavior==='kill'||part.behavior==='finish'?[{...part,id}]:[]);
    this.looseParts=this.map.parts.flatMap((part,id)=>part.anchored===false&&part.solid&&!part.behavior?[id]:[]);
    this.running=false;
    this.difficulty=START_DIFFICULTY;
    this.nextDecay=0;
    this.nextTouch=0;
    this.finishLock=0;
    this.announcement=null;
    this.spawners=SPAWNERS.map(spec=>({spec,at:0,index:1,count:0}));
  }

  hint() {
    if(!this.enabled)return '';
    if(this.announcement&&this.physics.time<this.announcement.until)return this.announcement.text;
    return 'Dodge the teapots and reach the red block at the far end. Teapot level: '+this.difficulty;
  }

  announce(text) {
    this.announcement={text,until:this.physics.time+ANNOUNCEMENT_SECONDS};
  }

  start(time) {
    this.running=true;
    this.difficulty=START_DIFFICULTY;
    this.nextDecay=time+DIFFICULTY_DECAY_SECONDS;
    this.finishLock=0;
    this.announcement=null;
    for(const spawner of this.spawners){spawner.at=time+FIRST_WAVE_DELAY;spawner.index=1;spawner.count=0;}
    for(const id of this.looseParts)this.physics.parts.activate(id);
  }

  stop() {
    this.running=false;
    for(const id of this.teapots.keys())this.physics.parts.hide(id);
    this.teapots.clear();
  }

  spawn(spec) {
    if(this.teapots.size>=MAX_TEAPOTS)return;
    const world=this.physics.parts;
    const id=world.create({
      p:spec.position(),q:[0,0,0,1],s:TEAPOT_SIZE.slice(),shape:0,color:randomColor(),alpha:1,solid:true,
      surfaces:[0,0,0,0,0,0],name:'Teapot',anchored:false,group:'Teapots'
    });
    if(id===null)return;
    const entry=world.activate(id);
    if(!entry){world.hide(id);return;}
    const [x,y,z]=spec.velocity();
    entry.body.setLinearDamping(.02);
    entry.body.setLinvel({x,y,z},true);
    this.teapots.set(id,{born:this.physics.time});
  }

  advance(spawner,time) {
    if(time-spawner.at>FIRST_WAVE_DELAY)spawner.at=time;
    for(let guard=0;guard<MAX_SPAWNS_PER_TICK&&time>=spawner.at;guard++) {
      if(spawner.index>spawner.count){spawner.count=randomInt(10,15);spawner.index=1;}
      this.spawn(spawner.spec);
      spawner.at+=Math.max(.02,spawner.spec.delay(spawner.index,this.difficulty));
      spawner.index++;
      if(spawner.index>spawner.count)spawner.at+=1;
    }
  }

  expire(time) {
    for(const [id,teapot] of this.teapots) {
      if(time-teapot.born<TEAPOT_LIFETIME)continue;
      this.physics.parts.hide(id);
      this.teapots.delete(id);
    }
  }

  decay(time) {
    if(time<this.nextDecay)return;
    this.nextDecay=time+DIFFICULTY_DECAY_SECONDS;
    if(this.difficulty<=MIN_DIFFICULTY)return;
    this.difficulty=Math.max(1,this.difficulty-DIFFICULTY_STEP);
    this.announce('Making the teapots less evil... Difficulty is now: '+this.difficulty);
  }

  teapotHits(time) {
    const world=this.physics.parts;
    for(const [id,teapot] of this.teapots) {
      if(time-teapot.born<TEAPOT_ARM_DELAY)continue;
      const body=world.bodies.get(id)?.body;
      if(!body)continue;
      const position=body.translation(),rotation=body.rotation();
      const part={
        p:[position.x,position.y,position.z],
        q:[rotation.x,rotation.y,rotation.z,rotation.w],
        s:this.map.parts[id].s.map(size=>size*TEAPOT_HIT_SCALE)
      };
      for(const player of this.combat.players.values())if(!player.dead&&touches(player.actor,part))this.combat.kill(player);
    }
  }

  zoneHits(time) {
    for(const player of this.combat.players.values()) {
      if(player.dead)continue;
      for(const zone of this.zones) {
        if(!touches(player.actor,zone))continue;
        if(zone.behavior==='kill'){this.combat.kill(player);break;}
        if(time<this.finishLock)continue;
        this.finishLock=time+FINISH_COOLDOWN;
        this.difficulty=Math.min(MAX_DIFFICULTY,this.difficulty+DIFFICULTY_STEP);
        this.announce(player.name+' has reached the end. The teapots gain strength! They are now level: '+this.difficulty);
        this.physics.place(player.actor,FINISH_DESTINATION.slice());
        player.actor.revision++;
      }
    }
  }

  tick() {
    if(!this.enabled)return;
    const time=this.physics.time;
    if(!this.combat.players.size){
      if(this.running)this.stop();
      return;
    }
    if(!this.running)this.start(time);
    this.expire(time);
    this.decay(time);
    for(const spawner of this.spawners)this.advance(spawner,time);
    if(time<this.nextTouch)return;
    this.nextTouch=time+TOUCH_INTERVAL;
    this.teapotHits(time);
    this.zoneHits(time);
  }
}
