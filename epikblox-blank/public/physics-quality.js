import {Vector3,Matrix4} from 'three';

const forward=new Vector3(),right=new Vector3(),up=new Vector3(),basis=new Matrix4();
const delta=new Vector3(),start=new Vector3();
const unitY=new Vector3(0,1,0),unitZ=new Vector3(0,0,1);

// Point local +Z down the flight path and keep local +Y upright. A shortest-arc
// quaternion adds an unwanted bank when both pitch and yaw are nonzero.
export function alignProjectile(mesh,velocity){
 if(velocity.lengthSq()<1e-10)return;
 forward.copy(velocity).normalize();
 right.crossVectors(Math.abs(forward.y)>.9999?unitZ:unitY,forward).normalize();
 up.crossVectors(forward,right).normalize();
 mesh.quaternion.setFromRotationMatrix(basis.makeBasis(right,up,forward));
}

export function configurePhysicsWorld(world){
 // Preserve the 120Hz simulation clock and movement protocol. Spend extra
 // contact work only inside Rapier; CCD can now resolve successive impacts.
 const parameters=world.integrationParameters;
 parameters.numSolverIterations=6;
 parameters.maxCcdSubsteps=4;
}

export function advanceProjectile(item,dt,physics){
 // Server snapshots reset age. Stop extrapolating after 250ms rather than
 // letting a lost packet send a ghost rocket through the entire map.
 const elapsed=Math.min(Math.max(0,dt),Math.max(0,.25-(item.age-dt)));
 if(elapsed>0){
  const gravity=item.kind==='rocket'?0:item.kind==='paintball'?106.2:196.2;
  start.copy(item.p);delta.copy(item.v).multiplyScalar(elapsed);delta.y-=gravity*elapsed*elapsed/2;
  let fraction=1;
  if(item.kind==='rocket'&&delta.lengthSq()>1e-10){
   const distance=delta.length(),direction=delta.clone().divideScalar(distance);
   // This is visual prediction only. The authoritative server still owns
   // projectile hits, damage, explosions, bounces and object destruction.
   const hit=physics.ray(start,direction,distance,null,c=>!!c.userData?.map);
   if(hit)fraction=Math.max(0,Math.min(1,(hit.timeOfImpact-.03)/distance));
  }
  item.p.addScaledVector(delta,fraction);item.v.y-=gravity*elapsed*fraction;
 }
 item.mesh.position.copy(item.p);
 if(item.audio)item.audio.position.copy(item.p);
 if(item.v.lengthSq()>.001)alignProjectile(item.mesh,item.v);
}
