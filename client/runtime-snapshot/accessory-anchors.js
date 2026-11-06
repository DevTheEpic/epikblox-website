import * as T from 'three';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {cleanAccessoryFit} from './accessory-fit.js';

const anchors=new WeakMap();
const bones={head:'Neck',body:'TorsoJoint',leftarm:'LeftShoulder',rightarm:'RightShoulder',leftleg:'LeftHip',rightleg:'RightHip'};
export function measureBodyPart(part,model){
  // SkinnedMesh.updateMatrixWorld refreshes its inverse bind transform.
  // updateWorldMatrix alone skips that override after the preview is centered.
  model.updateWorldMatrix(true,false);
  model.updateMatrixWorld(true);
  if(part.isSkinnedMesh)part.skeleton.update();
  const matrix=new T.Matrix4().copy(model.matrixWorld).invert().multiply(part.matrixWorld),box=new T.Box3(),point=new T.Vector3();
  for(let i=0;i<part.geometry.attributes.position.count;i++)box.expandByPoint(part.getVertexPosition(i,point).applyMatrix4(matrix));
  return box;
}
export function accessoryAnchors(model,parts){
  if(anchors.has(model))return anchors.get(model);
  const result={};
  for(const [name,boneName] of Object.entries(bones)){
    const part=parts[name==='body'?'torso':name];if(!part)continue;
    const box=measureBodyPart(part,model),bone=model.getObjectByName(boneName)||part;
    result[name]={box,bone,toBone:new T.Matrix4().copy(bone.matrixWorld).invert().multiply(model.matrixWorld)};
  }
  const full=new T.Box3();for(const a of Object.values(result))full.union(a.box);
  result.units=full.getSize(new T.Vector3()).y/6;
  anchors.set(model,result);return result;
}
export function mountAccessory(object,anchor){
  object.updateMatrix();object.applyMatrix4(anchor.toBone);anchor.bone.add(object);
  object.updateWorldMatrix(true,true);return object;
}
export function prepareAccessoryModel(root){
  const remove=[];
  root.traverse(part=>{
    if(part.isLight||part.isCamera){remove.push(part);return;}
    if(!part.isMesh)return;
    part.castShadow=true;part.receiveShadow=true;
    // Geometry/materials are shared by wearer clones; only skeletons are cloned.
    if(!part.isSkinnedMesh)part.frustumCulled=true;
    for(const material of Array.isArray(part.material)?part.material:[part.material]){
      if(material?.isMeshStandardMaterial||material?.isMeshPhysicalMaterial){
        if(!material.metalnessMap)material.metalness=Math.min(material.metalness,.1);
      }
    }
  });
  for(const object of remove)object.removeFromParent();
  return root;
}
export function fitCreationAccessory(model,parts,source,info){
  const cached=accessoryAnchors(model,parts),anchor=cached[info.attach]||cached.body;
  if(!anchor)return null;
  const fit=cleanAccessoryFit(info.fit);if(!fit)return null;
  const object=clone(source),pivot=new T.Group();pivot.add(object);
  object.updateWorldMatrix(true,true);object.traverse(p=>{if(p.isSkinnedMesh)p.skeleton.update();});
  const bounds=new T.Box3().setFromObject(object,true),size=bounds.getSize(new T.Vector3()),center=bounds.getCenter(new T.Vector3());
  if(bounds.isEmpty()||![...size.toArray(),...center.toArray()].every(Number.isFinite)||Math.max(...size.toArray())<1e-6)return null;
  const targetSize=anchor.box.getSize(new T.Vector3()),target=anchor.box.getCenter(new T.Vector3());
  const scale=info.attach==='head'?targetSize.x*1.1/Math.max(size.x,size.z,size.y*.5):targetSize.y*1.1/Math.max(size.x,size.y,size.z);
  object.position.sub(center);object.updateMatrix();
  pivot.scale.set(scale*fit.scale[0],scale*fit.scale[1],scale*fit.scale[2]);
  pivot.rotation.set(...fit.rotation.map(T.MathUtils.degToRad));
  if(info.attach==='head')target.y=anchor.box.max.y-targetSize.y*.2+size.y*scale*fit.scale[1]/2;
  pivot.position.copy(target).add(new T.Vector3().fromArray(fit.position).multiplyScalar(cached.units));
  pivot.userData.creationId=info.id||'draft';pivot.userData.avatarAccessory=true;
  // Unique names keep imported rigs out of the avatar animation bindings.
  object.traverse(p=>{p.name='Accessory_'+pivot.uuid+'_'+p.name;p.userData.avatarAccessory=true;});
  return mountAccessory(pivot,anchor);
}
export function clearCreationAccessories(model){
  const old=[];model.traverse(p=>{if(p.userData.creationId)old.push(p);});
  for(const object of old)object.removeFromParent();
}
