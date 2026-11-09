import {detectLadders} from './ladders.js';
import {PartWorld} from './part-world.js?v=4';
import {terrainCollider,terrainHeightAt,waterDepthAt} from './terrain-shape.js';
import {expandTerrainMap} from './procedural-terrain.js';

export const STEP=1/60;
export const VERSION=13;
export const MAX_STEP_HEIGHT=3.515206;
export const WALK_SPEED=16;
export const CLIMB_SPEED=WALK_SPEED*.7;
export const JUMP_POWER=50;
export const FLY_SPEED=48;
export const FLY_VERTICAL=40;

const DT=STEP/2;
const GRAVITY=196.2;
// Roblox's default jump power and gravity give a ~6.37-stud rise.
// Compensate our semi-implicit fixed step so that time discretization does not
// reduce the intended height. This module must match on client and server.
export const JUMP_HEIGHT=JUMP_POWER*JUMP_POWER/(2*GRAVITY);
const JUMP_SPEED=JUMP_POWER+GRAVITY*DT/2;
const RADIUS=0.85;
const SKIN=0.035;
const STEP_SPEED=20;
const LAUNCH_GROUND_DECAY=5;
const LAUNCH_AIR_DECAY=0.35;
const MAX_SLOPE=Math.PI/3+0.001;
const WALKABLE_NORMAL=Math.cos(MAX_SLOPE);
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const vec=a=>({x:a[0],y:a[1],z:a[2]});
const yawQuaternion=y=>({
  x:0,
  y:Math.sin(y/2),
  z:0,
  w:Math.cos(y/2)
});

export function roundedPoints(shape,size) {
  const points=[];

  if(shape===0) {
    for(let y=0;y<=12;y++)for(let x=0;x<24;x++) {
      const a=y*Math.PI/12,b=x*Math.PI/12;
      points.push(
        Math.sin(a)*Math.cos(b)*size[0]/2,
        Math.cos(a)*size[1]/2,
        Math.sin(a)*Math.sin(b)*size[2]/2
      );
    }
  } else {
    for(const end of [-0.5,0.5])for(let i=0;i<24;i++) {
      const a=i*Math.PI/12;
      if(shape===2) {
        points.push(
          end*size[0],
          Math.cos(a)*size[1]/2,
          Math.sin(a)*size[2]/2
        );
      } else {
        points.push(
          Math.cos(a)*size[0]/2,
          end*size[1],
          Math.sin(a)*size[2]/2
        );
      }
    }
  }

  return new Float32Array(points);
}

export class Physics {
  constructor(R,map,{authoritative=true,hitboxes=authoritative}={}) {
    map=expandTerrainMap(map);
    this.R=R;
    this.map=map;
    this.ladders=detectLadders(map);
    this.players=new Map();
    this.events=[];
    this.time=0;

    this.world=new R.World({x:0,y:-GRAVITY,z:0});
    this.authoritative=authoritative;
    this.hitboxes=hitboxes;
    this.world.timestep=DT;

    this.controller=this.world.createCharacterController(SKIN);
    this.controller.setSlideEnabled(true);
    this.controller.setMaxSlopeClimbAngle(MAX_SLOPE);
    this.controller.setMinSlopeSlideAngle(MAX_SLOPE+0.01);
    this.controller.setApplyImpulsesToDynamicBodies(false);

    this.parts=new PartWorld(R,this.world,map,roundedPoints,authoritative);
    this.installTerrain(map.terrain);

    this.world.step();
  }

  installTerrain(t){
    if(this.terrain){this.world.removeCollider(this.terrain,true);this.terrain=null;}
    if(!t)return;
    let shape;
    if(t.heightfield||t.classicMaterials){
      // Native heightfields avoid hundreds of thousands of duplicated vertices.
      const heights=new Float32Array((t.rows+1)*(t.columns+1));
      for(let i=0;i<=t.columns;i++)for(let j=0;j<=t.rows;j++)heights[i*(t.rows+1)+j]=t.heights[j*(t.columns+1)+i];
      shape=this.R.ColliderDesc.heightfield(t.rows,t.columns,heights,{x:t.columns*t.cell,y:1,z:t.rows*t.cell},this.R.HeightFieldFlags.FIX_INTERNAL_EDGES)
        .setTranslation(t.origin[0]+t.columns*t.cell/2,0,t.origin[1]+t.rows*t.cell/2);
    }else{const {vertices,indices}=terrainCollider(t);shape=this.R.ColliderDesc.trimesh(vertices,indices);}
    this.terrain=this.world.createCollider(shape.setFriction(0));this.terrain.userData={map:true,terrain:true};
  }

  replaceMap(value){
    const map=expandTerrainMap(value),changed=this.map.terrain!==map.terrain;
    const stepped=new Map([...this.players.values()].filter(a=>a.stepTarget).map(a=>[a,{id:this.map.parts[a.stepTarget.part]?.id,collider:this.parts.colliders.get(a.stepTarget.part)}]));
    this.parts.replaceMap(map);
    this.map=map;this.ladders=detectLadders(map);
    for(const [a,{id,collider}] of stepped){const part=map.parts.findIndex(p=>p.id===id);if(id&&part>=0&&this.parts.colliders.get(part)===collider)a.stepTarget.part=part;else a.stepTarget=null;}
    if(changed){
      this.installTerrain(map.terrain);
      for(const a of this.players.values()){
        const p=a.body.translation(),h=terrainHeightAt(map.terrain,p.x,p.z);
        if(h!==null&&p.y<h+.1){this.place(a,[p.x,h+.1,p.z]);a.revision++;}
      }
    }
    this.world.propagateModifiedBodyPositionsToColliders();
    return map;
  }

  spawn() {
    const candidates=this.map.spawns.map(p=>p.slice());

    for(const p of this.map.spawns)for(let i=0;i<8;i++) {
      const angle=i*Math.PI/4;
      const origin={
        x:p[0]+Math.sin(angle)*5,
        y:p[1]+2,
        z:p[2]+Math.cos(angle)*5
      };

      const hit=this.ray(
        origin,{x:0,y:-1,z:0},6,null,
        c=>!!c.userData?.map
      );

      if(hit&&hit.normal.y>=WALKABLE_NORMAL) {
        candidates.push([
          origin.x,
          origin.y-hit.timeOfImpact+0.1,
          origin.z
        ]);
      }
    }

    let best=candidates[0]||[0,20,0],score=-1;

    for(const p of candidates) {
      let distance=Infinity;

      for(const a of this.players.values()) {
        const b=a.body.translation();
        distance=Math.min(
          distance,
          Math.hypot(p[0]-b.x,p[1]-b.y,p[2]-b.z)
        );
      }

      if(distance>score) {
        score=distance;
        best=p;
      }
    }

    return best.slice();
  }

  add(id,position=this.spawn(),proxy=false) {
    this.remove(id);

    const body=this.world.createRigidBody(
      this.R.RigidBodyDesc.kinematicPositionBased()
        .setTranslation(...position)
    );

    const collider=this.world.createCollider(
      this.R.ColliderDesc.capsule(3-RADIUS,RADIUS)
        .setTranslation(0,3,0)
        .setCollisionGroups(0x00020003)
        .setFriction(0)
        .setRestitution(0),
      body
    );

    const a={
      id,body,collider,time:0,waitingForInput:false,
      dead:false,groundTime:0,climbCooldown:0,climbing:false,voidSent:false,
      colliders:[collider],
      proxy,
      yaw:0,
      grounded:false,
      stepTarget:null,
      lastGround:-100,
      jumpUntil:0,
      jumpCooldown:0,
      vy:0,
      state:'Idle',
      speed:0,
      ack:0,
      revision:0,
      velocity:{x:0,y:0,z:0},
      fly:false,inWater:false,swimming:false,
      launch:{x:0,z:0},
      input:{x:0,z:0,j:false,u:false,d:false}
    };

    // Local R6 bounds measured from avatar-hulls.json. Sensors follow the
    // authoritative body and stay out of locomotion and rigid-body contacts.
    if (this.hitboxes) {
      for (const [name,x,y,w,h,d] of [
        ['head',0,5.275,1.44,1.45,1.44],['torso',0,3.515,2.34,2.35,1.18],
        ['rightArm',-1.755,3.515,1.17,2.35,1.18],['leftArm',1.755,3.515,1.17,2.35,1.18],
        ['rightLeg',-.585,1.17,1.17,2.34,1.18],['leftLeg',.585,1.17,1.17,2.34,1.18]
      ]) {
        const shape=this.R.ColliderDesc.cuboid(w/2,h/2,d/2).setTranslation(x,y,0).setSensor(true).setCollisionGroups(0);
        const limb=this.world.createCollider(shape,body);
        limb.userData={player:id,limb:name,cosmetic:true};a.colliders.push(limb);
      }
    }
    collider.userData={player:id};
    this.players.set(id,a);
    this.world.step();
    return a;
  }

  remove(id) {
    const a=this.players.get(id);

    if(a) {
      this.world.removeRigidBody(a.body);
      this.players.delete(id);
    }
  }

  place(a,p,q=[0,0,0,1]) {
    a.yaw=Math.atan2(
      2*(q[3]*q[1]+q[0]*q[2]),
      1-2*(q[1]*q[1]+q[0]*q[0])
    );

    a.body.setTranslation(vec(p),true);
    a.body.setNextKinematicTranslation(vec(p));
    a.body.setRotation(yawQuaternion(a.yaw),true);
    a.body.setNextKinematicRotation(yawQuaternion(a.yaw));

    a.dead=false; for(const c of a.colliders)c.setEnabled(true);a.ladderLock=null;
    a.voidSent=false; a.groundTime=0; a.climbing=false;
    a.vy=0;
    a.stepTarget=null;
    a.jumpUntil=0;
    a.jumpCooldown=0;
    a.lastGround=-100;
    a.grounded=false;
    a.velocity={x:0,y:0,z:0};
    a.speed=0;
    a.state='Idle';a.inWater=false;a.swimming=false;
    a.ackPosition=null;
    a.launch={x:0,z:0};

    this.world.propagateModifiedBodyPositionsToColliders();
  }

  launch(a,{x=0,y=0,z=0}) {
    a.ladderLock=null;
    a.launch={x,z};
    a.vy=y;
    a.grounded=false;
    a.groundTime=0;
    a.lastGround=-100;
    a.stepTarget=null;
    a.climbing=false;
    a.climbCooldown=a.time+0.35;
  }

  proxy(id,p,q) {
    const a=this.players.get(id)||this.add(id,p,true);
    this.place(a,p,q);
  }

  input(a,input) {
    const x=Number.isFinite(input.x)?input.x:0;
    const z=Number.isFinite(input.z)?input.z:0;
    const length=Math.max(1,Math.hypot(x,z));

    a.input={x:x/length,z:z/length,j:!!input.j,u:!!input.u,d:!!input.d,lookYaw:Number.isFinite(input.lookYaw)?Math.atan2(Math.sin(input.lookYaw),Math.cos(input.lookYaw)):null};

    if(input.j)a.jumpUntil=a.time+0.12;
  }

  ray(origin,direction,length,a,predicate) {
    return this.world.castRayAndGetNormal(
      new this.R.Ray(origin,direction),
      length,true,
      undefined,undefined,undefined,
      a?.body,c=>!c.userData?.cosmetic&&(!predicate||predicate(c))
    );
  }

  sweep(a,desired,snap=false) {
    const c=this.controller;
    c.disableAutostep();
    if(snap)c.enableSnapToGround(0.18);
    else c.disableSnapToGround();
    const p=a.body.translation();
    const horizontal=Math.hypot(desired.x,desired.z)>1e-7;
    const floor=horizontal&&desired.y<=0&&desired.y>=-.08?
      this.ray({x:p.x,y:p.y+.08,z:p.z},{x:0,y:-1,z:0},.2,a,c=>!!c.userData?.map):null;
    const flat=floor&&floor.normal.y>.99999&&floor.timeOfImpact>=.08&&floor.timeOfImpact<.18;
    c.computeColliderMovement(a.collider,flat?{x:desired.x,y:0,z:desired.z}:desired,undefined,undefined,
      other=>!other.userData?.cosmetic&&other.parent()?.handle!==a.body.handle&&(!flat||other.handle!==floor.collider.handle));
    const m=c.computedMovement();
    let grounded=c.computedGrounded();
    if(flat) {
      const end=this.ray({x:p.x+m.x,y:p.y+.08,z:p.z+m.z},{x:0,y:-1,z:0},.2,a,c=>!!c.userData?.map);
      if(end&&end.normal.y>.99999&&end.timeOfImpact>=.08) {
        m.y=.08-end.timeOfImpact+SKIN;grounded=true;
      } else {m.y=Math.min(m.y,desired.y);grounded=false;}
    }
    const obstacles=[];
    let groundNormal=flat?{x:0,y:1,z:0}:null;
    for(let i=0;i<c.numComputedCollisions();i++) {
      const hit=c.computedCollision(i);
      if(hit?.normal1.y>=WALKABLE_NORMAL&&(!groundNormal||hit.normal1.y>groundNormal.y))groundNormal={...hit.normal1};
      if(hit?.collider?.userData?.map&&hit.normal1.y<WALKABLE_NORMAL&&hit.normal1.y>-.2&&
         desired.x*hit.normal1.x+desired.z*hit.normal1.z<-.00001) {
        obstacles.push({point:{...hit.witness1},normal:{...hit.normal1}});
        if(Math.hypot(a.input.x,a.input.z)>.1&&desired.y<=0) {
          this.parts.push(hit.collider.userData.part,a.input.x,a.input.z,hit.witness1);
        }
      }
    }
    return {x:m.x,y:m.y,z:m.z,grounded,obstacles,groundNormal};
  }

  translate(a,p) {
    a.body.setTranslation(p,true);
    a.body.setNextKinematicTranslation(p);
    this.world.propagateModifiedBodyPositionsToColliders();
  }

  findStep(a,desired,obstacles) {
    const length=Math.hypot(desired.x,desired.z);
    if(length<0.0001)return null;
    const p=a.body.translation();
    const dx=desired.x/length,dz=desired.z/length;
    const candidates=[];
    for(const contact of obstacles) {
      const n=contact.normal,point=contact.point;
      const flat=Math.hypot(n.x,n.z);
      if(flat<.1)continue;
      const hit=this.ray({
        x:point.x-n.x/flat*.08,
        y:p.y+MAX_STEP_HEIGHT,
        z:point.z-n.z/flat*.08
      },{x:0,y:-1,z:0},MAX_STEP_HEIGHT,a,c=>!!c.userData?.map);
      if(!hit||hit.normal.y<WALKABLE_NORMAL||hit.timeOfImpact<.0001)continue;
      const top=p.y+MAX_STEP_HEIGHT-hit.timeOfImpact;
      const rise=top+SKIN-p.y;
      if(rise<.04||rise>MAX_STEP_HEIGHT+.003)continue;
      candidates.push({y:top+SKIN,x:dx,z:dz,part:hit.collider.userData.part,until:a.time+rise/STEP_SPEED+.12});
    }
    candidates.sort((a,b)=>a.y-b.y);
    for(const target of candidates) {
      const height=target.y-p.y;
      const up=this.sweep(a,{x:0,y:height,z:0});
      if(up.y<height-.005)continue;
      this.translate(a,{x:p.x,y:target.y,z:p.z});
      const across=this.sweep(a,{x:desired.x,y:0,z:desired.z});
      this.translate(a,p);
      if(across.x*dx+across.z*dz<length*.95||Math.abs(across.y)>.02)continue;
      return target;
    }
    return null;
  }

  move(a,desired,steps=false,groundNormal=null) {
    const p=a.body.translation();
    const speed=Math.hypot(desired.x,desired.z);
    if(a.stepTarget&&(!steps||speed<.001||a.time>a.stepTarget.until||
      !this.parts.colliders.has(a.stepTarget.part)||this.parts.changed.get(a.stepTarget.part)?.gone||
      desired.x*a.stepTarget.x+desired.z*a.stepTarget.z<speed*.1))a.stepTarget=null;
    let m=this.sweep(a,desired,steps&&!a.stepTarget);
    if(steps&&!a.stepTarget&&m.obstacles.length) {
      // Capsule contacts wobble slightly on steep inclines. A contact aligned
      // with the ground is still a slope, not a stair to climb at STEP_SPEED.
      const obstacles=groundNormal?m.obstacles.filter(({normal:n})=>n.x*groundNormal.x+n.y*groundNormal.y+n.z*groundNormal.z<.99):m.obstacles;
      a.stepTarget=this.findStep(a,desired,obstacles);
    }
    if(a.stepTarget) {
      const rise=clamp(a.stepTarget.y-p.y,0,STEP_SPEED*DT);
      const up=this.sweep(a,{x:0,y:rise,z:0});
      if(up.y<rise-.005) {
        a.stepTarget=null;
      } else {
        this.translate(a,{x:p.x,y:p.y+up.y,z:p.z});
        const across=this.sweep(a,{x:desired.x,y:0,z:desired.z});
        this.translate(a,p);
        m={...across,y:up.y+across.y};
      }
    }
    const next={x:p.x+m.x,y:p.y+m.y,z:p.z+m.z};
    if(desired.y<=0&&!a.stepTarget) {
      const floor=this.ray({x:next.x,y:p.y+.1,z:next.z},
        {x:0,y:-1,z:0},.1+Math.max(0,p.y-next.y)+SKIN*2,a);
      if(floor&&floor.normal.y>=WALKABLE_NORMAL) {
        const y=p.y+.1-floor.timeOfImpact+SKIN;
        if(y>=next.y&&y<=p.y+SKIN) {
          next.y=y;
          m.grounded=true;
        }
      }
    }
    if(a.stepTarget&&next.y>=a.stepTarget.y-.005) {
      this.translate(a,next);
      const support=this.sweep(a,{x:0,y:-.18,z:0});
      this.translate(a,p);
      // Reaching a step height does not create a floor beyond the brick.
      m.grounded=support.grounded&&support.y>-.175;
      a.stepTarget=null;
    }
    const stepping=!!a.stepTarget;
    this.translate(a,next);
    return {x:next.x-p.x,y:next.y-p.y,z:next.z-p.z,
      grounded:m.grounded||stepping,stepping};
  }

  correct(a,delta) {
    const target=a.stepTarget;
    a.stepTarget=null;
    const moved=this.move(a,delta);
    const p=a.body.translation();
    a.stepTarget=target&&a.time<=target.until&&p.y<target.y-.005&&this.parts.colliders.has(target.part)&&!this.parts.changed.get(target.part)?.gone?target:null;
    return moved;
  }

  support(a) {
    const p=a.body.translation();
    const floor=this.ray({x:p.x,y:p.y+.08,z:p.z},{x:0,y:-1,z:0},.2,a,c=>!!c.userData?.map);
    if(floor&&floor.normal.y>.99999&&floor.timeOfImpact>=.08&&floor.timeOfImpact<.18)return floor.normal;
    const hit=this.sweep(a,{x:0,y:-.1,z:0});
    if(!hit.grounded||hit.y<=-.095)return null;
    // A capsule's center-bottom sits above an incline. Use the surface normal,
    // which is more stable than capsule contact normals near the slope limit.
    const surface=this.ray({x:p.x,y:p.y+.08,z:p.z},{x:0,y:-1,z:0},1.25,a,c=>!!c.userData?.map);
    return surface&&surface.normal.y>=WALKABLE_NORMAL?surface.normal:hit.groundNormal;
  }

  ladder(a) {
    if(a.time<a.climbCooldown||a.dead)return null;
    const p=a.body.translation(),i=a.input;
    for(const ladder of this.ladders) {
      if(p.y+4<ladder.low||p.y>ladder.high+.55)continue;
      const dx=p.x-ladder.center[0],dz=p.z-ladder.center[1];
      const [ax,az]=ladder.along,side=-az*dx+ax*dz,along=ax*dx+az*dz;
      if(Math.abs(along)>ladder.width/2+.5||Math.abs(side)>ladder.depth/2+RADIUS+.3)continue;
      let nearby=0;
      for(const id of ladder.parts) {
        const part=this.map.parts[id],change=this.parts.changed.get(id);
        if(change?.gone||change?.p&&Math.hypot(...change.p.map((v,k)=>v-part.p[k]))>.3)continue;
        if(part.p[1]>=p.y-2&&part.p[1]<=p.y+7)nearby++;
      }
      if(nearby<2)continue;
      const toward=(-az*i.x+ax*i.z)*-side;
      if(toward>.025||a.climbing&&a.ladderLock?.ladder===ladder)return ladder;
    }
    return null;
  }

  setDead(a,dead) {
    a.dead=dead; for(const c of a.colliders)c.setEnabled(!dead);
    if(dead) {a.input={x:0,z:0,j:false};a.vy=0;a.speed=0;a.state='Dead';a.stepTarget=null;a.inWater=false;a.swimming=false;a.ladderLock=null;}
  }

  step() {
    this.events.length=0;
    for(let n=0;n<2;n++) {
      this.time+=DT;
      for(const a of this.players.values()) {
        if(a.proxy||a.dead||a.waitingForInput)continue;
        this.stepActor(a);
      }
      this.world.step();
      this.parts.update(DT);
    }
  }

  // Replay delayed input on its own timeline without advancing the whole room.
  advanceActor(a,input) {
    this.input(a,input);
    if(a.proxy||a.dead||a.waitingForInput)return;
    this.stepActor(a);this.stepActor(a);
  }

  stepActor(a) {
        a.time+=DT;
        const wasGrounded=a.grounded;
        const input=a.input;
        const position=a.body.translation(),terrain=this.map.terrain;
        const swimming=!a.fly&&terrain&&waterDepthAt(terrain,position.x,position.z)>3.25&&position.y<terrain.waterLevel-1.1;
        a.inWater=!!(!a.fly&&terrain&&waterDepthAt(terrain,position.x,position.z)>0&&position.y<terrain.waterLevel-.05);
        a.swimming=!!swimming;
        const support=wasGrounded&&!swimming&&!a.stepTarget&&this.support(a);
        a.groundTime=support?a.groundTime+DT:0;
        if(support)a.lastGround=a.time;
        let ladder=a.fly||swimming?null:this.ladder(a);
        if(ladder&&a.ladderLock?.ladder!==ladder){
          const [ax,az]=ladder.along,side=-az*(position.x-ladder.center[0])+ax*(position.z-ladder.center[1]);
          a.ladderLock={ladder,x:position.x,z:position.z,towardX:az*Math.sign(side||1),towardZ:-ax*Math.sign(side||1)};
        }
        if(ladder&&a.ladderLock){
          const [ax,az]=ladder.along,sideways=input.x*ax+input.z*az;
          if(Math.abs(sideways)>.5){
            const lock=a.ladderLock;
            this.launch(a,{x:ax*Math.sign(sideways)*10-lock.towardX*6,y:JUMP_SPEED*.72,z:az*Math.sign(sideways)*10-lock.towardZ*6});
            a.ladderLock=null;ladder=null;a.jumpUntil=0;a.jumpCooldown=a.time+.2;this.events.push({id:a.id,name:'jump'});
          }
        }
        if(!ladder)a.ladderLock=null;
        a.climbing=!!ladder;
        if(!a.fly&&!swimming&&a.jumpUntil>a.time&&a.time>=a.jumpCooldown&&
          (ladder||a.groundTime>=DT*2||a.time-a.lastGround<.06&&!wasGrounded)) {
          a.vy=JUMP_SPEED;a.stepTarget=null;a.grounded=false;a.groundTime=0;
          if(a.ladderLock){a.launch.x=-a.ladderLock.towardX*10;a.launch.z=-a.ladderLock.towardZ*10;a.ladderLock=null;}
          a.climbing=false;a.climbCooldown=a.time+.35;
          a.lastGround=-100;a.jumpUntil=0;a.jumpCooldown=a.time+.2;
          this.events.push({id:a.id,name:'jump'});
        }
        const floatY=swimming?terrain.waterLevel-3.2+(input.j?1.5:0):0;
        a.vy=a.fly?(input.u?FLY_VERTICAL:0)-(input.d?FLY_VERTICAL:0):
          swimming?clamp(a.vy+((floatY-position.y)*30-a.vy*9)*DT,-18,12):
          a.climbing?clamp(input.x*a.ladderLock.towardX+input.z*a.ladderLock.towardZ,-1,1)*CLIMB_SPEED:
          a.stepTarget?0:Math.max(-180,a.vy-GRAVITY*DT);
        const beforeY=a.vy;
        const speed=a.fly?FLY_SPEED:swimming?11:WALK_SPEED;
        const launch=a.launch;
        const desired={x:(input.x*speed+launch.x)*DT,y:a.vy*DT,z:(input.z*speed+launch.z)*DT};
        if(a.climbing){desired.x=a.ladderLock.x-position.x;desired.z=a.ladderLock.z-position.z;launch.x=launch.z=0;}
        // Follow walkable ground without shortening horizontal walking speed.
        // Leave jumping, swimming, climbing and flight to their own vertical motion.
        const followSlope=support&&support.y>=WALKABLE_NORMAL&&support.y<.99999&&a.vy<=0&&!swimming&&!a.climbing&&!a.fly&&!a.stepTarget;
        if(followSlope) {
          desired.y=-(support.x*desired.x+support.z*desired.z)/support.y;
        }
        const m=this.move(a,desired,
          wasGrounded&&a.vy<=0&&!a.climbing&&!a.fly&&!swimming,followSlope?support:null);
        a.grounded=!swimming&&m.grounded&&beforeY<=0;
        const decay=Math.exp(-(a.grounded?LAUNCH_GROUND_DECAY:LAUNCH_AIR_DECAY)*DT);
        launch.x*=decay;
        launch.z*=decay;
        if(Math.hypot(launch.x,launch.z)<0.5){launch.x=0;launch.z=0;}
        if(a.grounded) a.vy=0;
        else if(beforeY>0&&m.y<beforeY*DT-.001&&!a.climbing)a.vy=0;
        if(a.grounded&&!wasGrounded&&beforeY<-65)this.events.push({id:a.id,name:'fall'});
        a.velocity={x:m.x/DT,y:m.y/DT,z:m.z/DT};
        a.speed=Math.hypot(a.velocity.x,a.velocity.z);
        if(Number.isFinite(input.lookYaw)) {
          a.yaw=input.lookYaw;
        } else if(!a.climbing&&Math.hypot(input.x,input.z)>.05) {
          const goal=Math.atan2(input.x,input.z);
          const turn=Math.atan2(Math.sin(goal-a.yaw),Math.cos(goal-a.yaw));
          a.yaw+=clamp(turn,-20*DT,20*DT);
        }
        const q=yawQuaternion(a.yaw);
        a.body.setRotation(q,true);a.body.setNextKinematicRotation(q);
        a.state=swimming?(a.speed>.5?'Walk':'Idle'):a.climbing?'Climb':a.grounded||beforeY<=0&&a.time-a.lastGround<.06
          ?a.speed>.5&&Math.hypot(input.x,input.z)>.05?'Walk':'Idle':a.vy>1?'Jump':'Fall';
        const p=a.body.translation();
        if((!Number.isFinite(p.y)||p.y<-100)&&!a.voidSent) {
          a.voidSent=true;
          this.events.push({id:a.id,name:'void'});
        }
  }

  snapshot(a) {
    const p=a.body.translation();
    const q=a.body.rotation();
    const v=a.velocity;

    return {
      p:[p.x,p.y,p.z],
      q:[q.x,q.y,q.z,q.w],
      v:[v.x,v.y,v.z],
      w:[0,0,0],
      state:a.state,
      speed:a.speed,
      ack:a.ack,
      ackPosition:a.ackPosition||null,
      revision:a.revision,
      grounded:a.grounded,
      fly:!!a.fly,
      inWater:!!a.inWater,swimming:!!a.swimming,
      l:[a.launch.x,a.launch.z]
    };
  }

  dispose() {
    this.world.free();
  }
}
