// Contact graph is built on demand, not traversed from every render/physics
// frame. Unsupported connected bricks become a single compound rigid body.
export class StructuralSupport {
 constructor(parts){this.parts=parts;this.edges=new Map();this.anchors=new Map();this.ready=false;}
 eligible(id){const p=this.parts.map.parts[id];return p?.solid&&p.anchored===false&&!p.behavior&&!this.parts.changed.get(id)?.gone;}
 build(){
  if(this.ready)return;const p=this.parts,{R,world}=p;
  world.propagateModifiedBodyPositionsToColliders();
  for(const [id,part] of p.map.parts.entries()){
   if(!this.eligible(id)||p.bodies.has(id))continue;
   const collider=p.colliders.get(id);if(!collider)continue;
   const edges=new Set(),anchors=new Set();this.edges.set(id,edges);this.anchors.set(id,anchors);
   world.intersectionsWithShape(collider.translation(),collider.rotation(),new R.Cuboid(...part.s.map(n=>n/2+.08)),other=>{
    if(other.handle===collider.handle||!other.userData?.map)return true;
    const contact=collider.contactCollider(other,.08);if(!contact||contact.distance>.08)return true;
    const neighbor=other.userData.part;
    if(this.eligible(neighbor))edges.add(neighbor);else if(other.userData.terrain)anchors.add('terrain');else if(Number.isInteger(neighbor))anchors.add(neighbor);
    return true;
   });
  }
  // Symmetric edges also cover small shapes whose broadphase query was tighter.
  for(const [id,edges] of this.edges)for(const next of edges){if(!this.edges.has(next))this.edges.set(next,new Set());this.edges.get(next).add(id);}
  this.ready=true;
 }
 collapseFrom(damaged){
  if(!this.parts.authoritative)return;this.build();const p=this.parts,seen=new Set();
  const starts=damaged.flatMap(id=>[...(this.edges.get(id)||[])]);
  for(const start of starts){
   if(seen.has(start)||!this.eligible(start)||p.bodies.has(start))continue;
   const group=[],queue=[start];seen.add(start);let supported=false;
   for(let i=0;i<queue.length;i++){
    const id=queue[i];group.push(id);
    for(const anchor of this.anchors.get(id)||[])if(anchor==='terrain'||p.colliders.has(anchor)&&!p.changed.get(anchor)?.gone)supported=true;
    for(const next of this.edges.get(id)||[])if(!seen.has(next)&&this.eligible(next)&&!p.bodies.has(next)){seen.add(next);queue.push(next);}
   }
   if(!supported&&group.length)p.createAssembly(group);
  }
 }
 invalidate(){this.ready=false;this.edges.clear();this.anchors.clear();}
}
