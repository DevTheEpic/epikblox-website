import * as T from 'three';
const active=new Set();
const flagged=o=>o.userData?.avatarAccessory||o.userData?.accessoryId||o.userData?.creationId;

// Cosmetic debris never creates a physics body or collider. The living avatar's
// equipment is left intact for respawning; only the baked visual copies fall.
export function createFallingAccessories({scene,physics,actor,v=[0,0,0],impulse=[0,0,0]},bake,cloneMaterial){
 const pieces=[];let age=0,disposed=false;
 actor.model.updateWorldMatrix(true,true);
 const roots=[];
 actor.model.traverseVisible(object=>{
  if(!flagged(object)||object.userData.gameTool||object.userData.spawnShield)return;
  for(let p=object.parent;p&&p!==actor.model;p=p.parent)if(flagged(p))return;
  roots.push(object);
 });
 const gravity=Number.isFinite(physics?.world?.gravity?.y)?physics.world.gravity.y:-196.2;
 for(const [index,source] of roots.slice(0,32).entries()){
  const box=new T.Box3().setFromObject(source);if(box.isEmpty())continue;
  const origin=box.getCenter(new T.Vector3()),inverse=new T.Matrix4().makeTranslation(-origin.x,-origin.y,-origin.z),root=new T.Group();
  root.name='FallenAccessory';root.userData.fallenAccessory78=true;root.position.copy(origin);
  source.traverseVisible(mesh=>{
   if(!mesh.isMesh||mesh.userData.gameTool||mesh.userData.spawnShield)return;
   const material=Array.isArray(mesh.material)?mesh.material.map(cloneMaterial):cloneMaterial(mesh.material);
   const copy=new T.Mesh(bake(mesh,inverse),material);copy.name=mesh.name;copy.renderOrder=mesh.renderOrder;root.add(copy);
  });
  if(!root.children.length)continue;
  const angle=index*2.3999632297,velocity=new T.Vector3((v[0]||0)+(impulse[0]||0)+Math.cos(angle), (v[1]||0)+(impulse[1]||0), (v[2]||0)+(impulse[2]||0)+Math.sin(angle));
  const piece={root,origin,velocity,angle,released:false,release(){
   if(this.released)return;this.released=true;root.removeFromParent();active.delete(this);
   root.traverse(mesh=>{if(!mesh.isMesh)return;mesh.geometry.dispose();for(const material of [].concat(mesh.material))material.dispose();});
  }};
  while(active.size>=160)active.values().next().value.release();
  active.add(piece);scene.add(root);pieces.push(piece);
 }
 return {pieces,update(dt=1/60){
  if(disposed)return;age+=Math.max(0,Math.min(.25,dt));
  for(const p of pieces){if(p.released)continue;
   if(age>=6){p.release();continue;}
   p.root.position.copy(p.origin).addScaledVector(p.velocity,age);p.root.position.y+=.5*gravity*age*age;
   p.root.rotation.set(age*.7,age*Math.sin(p.angle),age*Math.cos(p.angle)*.8);
  }
 },dispose(){if(disposed)return;disposed=true;for(const p of pieces)p.release();}};
}
