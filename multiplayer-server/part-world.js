import {StructuralSupport} from './structural-support.js';
const vec=a=>({x:a[0],y:a[1],z:a[2]});
const quat=a=>({x:a[0],y:a[1],z:a[2],w:a[3]});
const round=x=>Math.round(x*1000)/1000;

export class PartWorld {
  constructor(R,world,map,shape,authoritative=true) {
    this.R=R;this.world=world;this.map=map;this.shape=shape;
    this.authoritative=authoritative;
    this.originalLength=map.parts.length;
    this.colliders=new Map();this.bodies=new Map();this.changed=new Map();
    this.dirty=new Set();this.clock=0;
    this.structure=new StructuralSupport(this);
    map.parts.forEach((part,id)=>this.restore(id));
  }

  descriptor(part) {
    const s=part.s;
    const d=part.shape===1?this.R.ColliderDesc.cuboid(...s.map(x=>Math.max(.02,x/2))):
      this.R.ColliderDesc.convexHull(this.shape(part.shape,s));
    return d?.setFriction(.5).setRestitution(.12).setDensity(.7);
  }

  replaceMap(map) {
    const before=this.map.parts,oldIds=new Map(before.map((part,id)=>[part.id??id,id]));
    const kept=new Map(),reused=new Set();
    const equal=(a,b)=>a.shape===b.shape&&a.solid===b.solid&&a.anchored===b.anchored&&
      ['p','q','s'].every(key=>a[key].every((v,i)=>v===b[key][i]));
    for(const [id,part] of map.parts.entries()){
      const old=oldIds.get(part.id??id);
      if(old!==undefined&&equal(before[old],part)&&!this.bodies.has(old)&&!this.changed.has(old)&&this.colliders.has(old)){
        kept.set(id,this.colliders.get(old));reused.add(old);
      }
    }
    for(const id of [...this.colliders.keys()])if(!reused.has(id))this.erase(id);
    this.map=map;this.originalLength=map.parts.length;this.colliders=kept;
    this.bodies.clear();this.changed.clear();this.dirty.clear();
    this.structure.invalidate();
    for(const [id,part] of map.parts.entries()){
      const collider=kept.get(id);
      if(collider)collider.userData={map:true,part:id};
      else this.restore(id);
    }
  }

  restore(id) {
    const part=this.map.parts[id];
    this.erase(id);
    if(this.authoritative && this.map.studioDynamics && !part.anchored){
      this.changed.delete(id);
      this.activate(id);
      return;
    }
    if(!part.solid)return;
    const d=this.descriptor(part);
    if(!d)throw new Error('Invalid part collider: '+id);
    const c=this.world.createCollider(d.setTranslation(...part.p).setRotation(quat(part.q)));
    c.userData={map:true,part:id};this.colliders.set(id,c);
  }

  erase(id) {
    const b=this.bodies.get(id);
    if(b?.assembly){this.world.removeCollider(this.colliders.get(id),true);b.assembly.delete(id);if(!b.assembly.size)this.world.removeRigidBody(b.body);}
    else if(b)this.world.removeRigidBody(b.body);
    else if(this.colliders.has(id))this.world.removeCollider(this.colliders.get(id),true);
    this.bodies.delete(id);this.colliders.delete(id);
  }

  createAssembly(ids,motion=null) {
    const states=ids.map(id=>{const c=this.colliders.get(id);return {id,p:c.translation(),q:c.rotation()};});
    const center=states.reduce((a,s)=>({x:a.x+s.p.x/ids.length,y:a.y+s.p.y/ids.length,z:a.z+s.p.z/ids.length}),{x:0,y:0,z:0});
    for(const id of ids)this.erase(id);
    const body=this.world.createRigidBody(this.R.RigidBodyDesc.dynamic().setTranslation(center.x,center.y,center.z).setCcdEnabled(true).setLinearDamping(.18).setAngularDamping(.65).setAdditionalSolverIterations(4).setCanSleep(true));
    if(motion){const v=motion.linear,w=motion.angular,d={x:center.x-motion.center.x,y:center.y-motion.center.y,z:center.z-motion.center.z};body.setLinvel({x:v.x+w.y*d.z-w.z*d.y,y:v.y+w.z*d.x-w.x*d.z,z:v.z+w.x*d.y-w.y*d.x},true);body.setAngvel(w,true);}
    const assembly=new Set(ids);
    for(const {id,p,q} of states){const c=this.world.createCollider(this.descriptor(this.map.parts[id]).setTranslation(p.x-center.x,p.y-center.y,p.z-center.z).setRotation(q),body);c.userData={map:true,part:id};this.colliders.set(id,c);this.bodies.set(id,{id,body,assembly,awake:this.clock});this.dirty.add(id);}
    return body;
  }

  splitAssembly(members) {
    if(members.size<2)return;
    const seen=new Set(),groups=[];
    for(const id of members){if(seen.has(id))continue;const group=[id];seen.add(id);for(let i=0;i<group.length;i++)for(const neighbor of this.structure.edges.get(group[i])||[])if(members.has(neighbor)&&!seen.has(neighbor)){seen.add(neighbor);group.push(neighbor);}groups.push(group);}
    if(groups.length<2)return;
    const body=this.bodies.get([...members][0]).body,motion={linear:body.linvel(),angular:body.angvel(),center:body.translation()};
    for(const group of groups)this.createAssembly(group,motion);
  }

  activate(id,impulse=null,breakAssembly=false) {
    if(!this.authoritative)return null;
    const part=this.map.parts[id];
    if(!part||part.anchored!==false||(!part.solid&&!this.map.studioDynamics)||part.behavior)return null;
    let entry=this.bodies.get(id);
    if(entry?.assembly&&breakAssembly){
      const c=this.colliders.get(id),p=c.translation(),q=c.rotation();this.changed.set(id,{...this.changed.get(id),id,p:[p.x,p.y,p.z],q:[q.x,q.y,q.z,q.w]});this.erase(id);entry=null;
    }
    if(entry?.gone)return null;
    if(!entry) {
      const old=this.changed.get(id);
      if(old?.gone)return null;
      this.erase(id);
      const body=this.world.createRigidBody(this.R.RigidBodyDesc.dynamic()
        .setTranslation(...(old?.p||part.p)).setRotation(quat(old?.q||part.q))
        .setCcdEnabled(true).setLinearDamping(.18).setAngularDamping(.65)
        .setAdditionalSolverIterations(2).setCanSleep(true));
      const desc=this.descriptor(part);
      if(!part.solid)desc.setCollisionGroups(0).setSolverGroups(0);
      const collider=this.world.createCollider(desc,body);
      collider.userData={map:true,part:id};
      this.colliders.set(id,collider);
      entry={id,body,awake:this.clock};this.bodies.set(id,entry);
    } else {
      entry.body.setBodyType(this.R.RigidBodyType.Dynamic,true);
      entry.body.wakeUp();entry.awake=this.clock;
    }
    if(impulse)entry.body.applyImpulse(impulse,true);
    this.dirty.add(id);
    return entry;
  }

  push(id,x,z,contact=null) {
    const part=this.map.parts[id];
    if(!part?.loose&&!this.bodies.has(id))return;
    const entry=this.activate(id);
    if(!entry)return;
    const body=entry.body, mass=Math.max(.01,body.mass());
    const point=contact||this.colliders.get(id).translation();
    const v=body.velocityAtPoint(point);
    const impulse={x:(x*16-v.x)*mass*.18,y:0,z:(z*16-v.z)*mass*.18};
    const magnitude=Math.hypot(impulse.x,impulse.z);
    const factor=Math.min(1,12/Math.max(.001,magnitude));
    body.applyImpulseAtPoint({x:impulse.x*factor,y:0,z:impulse.z*factor},point,true);
  }

  blast(p,radius=12) {
    if(!this.authoritative)return;
    this.structure.build();
    const nearby=[];
    this.map.parts.forEach((part,id)=>{
      if(part.anchored!==false||!part.solid||part.behavior||this.changed.get(id)?.gone)return;
      const collider=this.colliders.get(id);if(!collider)return;
      const at=collider.translation();
      if(Math.hypot(at.x-p[0],at.y-p[1],at.z-p[2])>radius+Math.hypot(...part.s)/2)return;
      const nearest=collider.projectPoint(vec(p),true).point;
      const d=Math.hypot(nearest.x-p[0],nearest.y-p[1],nearest.z-p[2]);
      if(d<radius)nearby.push({id,d,at,nearest});
    });
    nearby.sort((a,b)=>a.d-b.d);
    const damaged=[],assemblies=new Set();
    for(const {id,d,at,nearest} of nearby.slice(0,40)) {
      const assembly=this.bodies.get(id)?.assembly;if(assembly)assemblies.add(assembly);
      const entry=this.activate(id,null,true);if(!entry)continue;damaged.push(id);
      const mass=Math.min(2000,entry.body.mass());
      const length=Math.max(1,Math.hypot(at.x-p[0],at.y-p[1],at.z-p[2]));
      const strength=55*(1-d/radius);
      entry.body.applyImpulseAtPoint({x:(at.x-p[0])/length*strength*mass,
        y:((at.y-p[1])/length*strength+20)*mass,z:(at.z-p[2])/length*strength*mass},nearest,true);
    }
    for(const members of assemblies)this.splitAssembly(members);
    this.structure.collapseFrom(damaged);
  }

  hide(id) {
    if(this.authoritative)this.structure.build();
    const assembly=this.bodies.get(id)?.assembly;
    this.erase(id);const state={...this.changed.get(id),id,gone:true};this.changed.set(id,state);this.dirty.add(id);
    if(this.authoritative)this.structure.collapseFrom([id]);
    if(assembly)this.splitAssembly(assembly);
  }

  create(part) {
    let id=this.originalLength;
    while(id<this.map.parts.length&&!this.changed.get(id)?.gone)id++;
    if(id>=this.originalLength+192)return null;
    this.map.parts[id]=structuredClone(part);this.restore(id);
    this.structure.invalidate();
    this.changed.set(id,{id,p:part.p,q:part.q,gone:false,definition:structuredClone(part)});
    this.dirty.add(id);return id;
  }

  paint(id,color) {
    const part=this.map.parts[id];if(!part||this.changed.get(id)?.gone)return;
    this.changed.set(id,{id,p:part.p,q:part.q,...this.changed.get(id),color});this.dirty.add(id);
  }

  restoreIds(ids) {
    this.structure.invalidate();
    for(const id of ids) {
      this.restore(id);const part=this.map.parts[id];
      this.changed.set(id,{id,p:part.p,q:part.q,color:part.color,gone:false});this.dirty.add(id);
    }
    this.world.propagateModifiedBodyPositionsToColliders();
  }

  setKinematic(id,p,q=this.map.parts[id].q) {
    if(!this.colliders.has(id)){
      if(this.map.parts[id]&&!this.changed.get(id)?.gone){
        this.changed.set(id,{...this.changed.get(id),id,p:[...p],q:[...q]});this.dirty.add(id);
      }
      return;
    }
    let entry=this.bodies.get(id);
    if(entry?.assembly){this.erase(id);entry=null;}
    if(!entry) {
      this.erase(id);
      const body=this.world.createRigidBody(this.R.RigidBodyDesc.kinematicPositionBased().setTranslation(...p).setRotation(quat(q)));
      const c=this.world.createCollider(this.descriptor(this.map.parts[id]),body);
      c.userData={map:true,part:id};this.colliders.set(id,c);
      entry={id,body,awake:this.clock};this.bodies.set(id,entry);
    }
    entry.body.setBodyType(this.R.RigidBodyType.KinematicPositionBased,true);
    entry.body.setTranslation(vec(p),true);entry.body.setNextKinematicTranslation(vec(p));
    entry.body.setRotation(quat(q),true);entry.body.setNextKinematicRotation(quat(q));
    this.dirty.add(id);
  }

  apply(states) {
    for(const state of states||[]) {
      if(!Number.isInteger(state.id)||state.id<0||state.id>=this.originalLength+(this.extraLimit??192))continue;
      if(state.definition&&state.id>=this.originalLength&&JSON.stringify(this.map.parts[state.id])!==JSON.stringify(state.definition)) {
        this.map.parts[state.id]=structuredClone(state.definition);this.restore(state.id);
      }
      if(!this.map.parts[state.id])continue;
      if(state.gone){this.hide(state.id);continue;}
      if(!Array.isArray(state.p)||!Array.isArray(state.q))continue;
      if(!this.colliders.has(state.id))this.restore(state.id);
      this.setKinematic(state.id,state.p,state.q);
      this.changed.set(state.id,state);
    }
    this.world.propagateModifiedBodyPositionsToColliders();
  }

  update(dt) {
    this.clock+=dt;
    if(!this.authoritative)return;
    for(const [id,entry] of this.bodies) {
      const b=entry.body;
      if(!b.isDynamic()||b.isSleeping())continue;
      const v=b.linvel(),w=b.angvel(),speed=Math.hypot(v.x,v.y,v.z),spin=Math.hypot(w.x,w.y,w.z);
      if(speed>160)b.setLinvel({x:v.x*160/speed,y:v.y*160/speed,z:v.z*160/speed},false);
      if(spin>16)b.setAngvel({x:w.x*16/spin,y:w.y*16/spin,z:w.z*16/spin},false);
      this.dirty.add(id);
    }
  }

  snapshot(full=false) {
    const out=[];
    for(const id of this.dirty) {
      const b=this.bodies.get(id)?.body;
      if(b) {
        const c=b.isKinematic()?b:this.colliders.get(id),p=c.translation(),q=c.rotation();
        this.changed.set(id,{...this.changed.get(id),id,p:[p.x,p.y,p.z].map(round),q:[q.x,q.y,q.z,q.w].map(round)});
      }
      const state=this.changed.get(id);if(state)out.push(state);
    }
    if(!full)this.dirty.clear();
    return full?[...this.changed.values()]:out;
  }

  reset() {
    for(const id of new Set([...this.bodies.keys(),...this.changed.keys()])) {
      if(id>=this.originalLength)this.erase(id);else this.restore(id);
    }
    this.map.parts.length=this.originalLength;
    this.changed.clear();this.dirty.clear();
    this.structure.invalidate();
    this.world.propagateModifiedBodyPositionsToColliders();
  }
}
