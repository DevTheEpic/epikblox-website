import * as T from 'three';
// Reuse the expensive scratch objects; keep the same world-space bounds checks.
export function createCameraBodyCheck(){
 const bounds=new T.Box3(),parts=new WeakMap();
 return(actor,position)=>{
  let meshes=parts.get(actor);if(!meshes){meshes=Object.values(actor.parts);parts.set(actor,meshes);}
  for(const mesh of meshes)if(bounds.setFromObject(mesh).containsPoint(position))return true;
  return false;
 };
}
