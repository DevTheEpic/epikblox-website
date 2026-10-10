import {Vector3} from 'three';

const IDENTITY={x:0,y:0,z:0,w:1};
const CLEARANCE=.015;
export const CAMERA_RADIUS=.28;

// Sweep a volume, not just the center ray: corners and the near plane must
// remain outside walls too. Start at the real head, before the shift-lock offset.
export function createCameraObstruction(physics){
 const {R,world}=physics,shape=new R.Ball(CAMERA_RADIUS),start=new Vector3(),direction=new Vector3(),lastSafe=new Vector3();
 let hasSafe=false;
 const blocks=c=>!!c.userData?.map&&!c.userData?.cosmetic&&!c.isSensor();
 const overlap=p=>world.intersectionWithShape(p,IDENTITY,shape,undefined,undefined,undefined,undefined,blocks);
 function separate(point){
  // A moving part or a low ceiling can overlap the head before this frame.
  // Resolve that overlap rather than skipping collision or hiding a model.
  for(let i=0;i<12;i++){
   const collider=overlap(point);if(!collider)return true;
   const contact=collider.contactShape(shape,point,IDENTITY,0);if(!contact)return false;
   point.addScaledVector(contact.normal1,Math.max(CLEARANCE,-contact.distance+CLEARANCE));
  }
  return !overlap(point);
 }
 return function resolve(head,desired,out){
  start.copy(head);
  if(!separate(start)&&hasSafe&&!overlap(lastSafe))start.copy(lastSafe);
  direction.copy(desired).sub(start);const distance=direction.length();out.copy(start);
  if(distance>1e-6){
   direction.divideScalar(distance);
   const hit=world.castShape(start,IDENTITY,direction,shape,CLEARANCE,distance,true,undefined,undefined,undefined,undefined,blocks);
   out.addScaledVector(direction,hit?Math.max(0,hit.time_of_impact-CLEARANCE):distance);
  }
  if(separate(out)){lastSafe.copy(out);hasSafe=true;}
  else if(hasSafe&&!overlap(lastSafe))out.copy(lastSafe);
  return out;
 };
}

// Camera hits behind the weapon must not make a shot turn back into a wall.
// The server still sweeps from the player's chest to the muzzle and collides
// every projectile with nearby walls, including walls in front of the weapon.
export function aimFromMuzzle(ray,target,muzzle,direction){
 direction.copy(target).sub(muzzle);
 if(direction.dot(ray.direction)<=.05)direction.copy(ray.direction);
 return direction.normalize();
}
