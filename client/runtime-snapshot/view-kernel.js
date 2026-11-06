import * as T from 'three';

export function createProfileRig(basis){
 const root=new T.Group();root.add(basis);root.updateMatrixWorld(true);
 const geometries=new Set(),materials=new Set(),skeletons=new Set();
 basis.traverse(object=>{
  if(!object.isMesh)return;
  geometries.add(object.geometry);for(const material of [].concat(object.material))materials.add(material);
  if(object.skeleton){skeletons.add(object.skeleton);object.skeleton.update();object.computeBoundingSphere();}
 });
 let disposed=false;
 return {root,dispose(){
  if(disposed)return;disposed=true;root.removeFromParent();
  for(const geometry of geometries)geometry.dispose();for(const skeleton of skeletons)skeleton.dispose();for(const material of materials)material.dispose();
 }};
}

const samples=[[0,9.6,0],[0,7.2,0],[-1,7.7,0],[1,7.7,0],[-.5,3,0],[.5,3,0]];
export function createProfileVisibility(camera,physics,mine){
 const eye=new T.Vector3(),point=new T.Vector3(),screen=new T.Vector3(),direction=new T.Vector3();
 const opaque=collider=>!!collider.userData?.map&&!collider.isSensor()&&(physics.map.parts[collider.userData.part]?.alpha??1)>.85;
 return root=>{
  camera.updateMatrixWorld();root.updateMatrixWorld(true);camera.getWorldPosition(eye);
  for(const sample of samples){
   point.fromArray(sample).applyMatrix4(root.matrixWorld);screen.copy(point).project(camera);
   if(screen.z < -1||screen.z>1||Math.abs(screen.x)>.98||Math.abs(screen.y)>.98)continue;
   direction.copy(point).sub(eye);const distance=direction.length();if(distance<.2)return true;
   direction.divideScalar(distance);
   if(!physics.ray(eye,direction,distance-.1,mine,opaque))return true;
  }
  return false;
 };
}
