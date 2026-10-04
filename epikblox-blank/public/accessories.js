import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {CATALOG_ITEMS,catalogItem} from './catalog-items.js';
import {loadCreationInfos,creationModelUrl} from './creations.js';

const models=new Map();
let loading;
export function prepareAccessories(){
  return loading ||= Promise.all(CATALOG_ITEMS.map(async item=>{
    const gltf=await new GLTFLoader().loadAsync(item.model);
    gltf.scene.traverse(part=>{if(part.isMesh){part.castShadow=true;part.receiveShadow=true;}});
    models.set(item.id,gltf.scene);
  })).catch(error=>{loading=null;throw error;});
}

export function attachAccessories(model,parts,ids=[]){
  if(!parts.head)return;
  const bone=model.getObjectByName('Neck')||parts.head;
  for(const old of [...bone.children])if(old.userData.accessoryId)old.removeFromParent();
  model.updateWorldMatrix(true,true);
  const bounds=new T.Box3().setFromObject(parts.head);
  const center=bounds.getCenter(new T.Vector3()),size=bounds.getSize(new T.Vector3());
  for(const id of new Set(Array.isArray(ids)?ids:[])){
    const item=catalogItem(id);
    if(!item||!models.has(id))continue;
    const object=models.get(id).clone(true);
    object.userData.accessoryId=id;
    if(item.fit==='top'){
      object.scale.setScalar(size.x*.75);
      object.position.set(center.x,bounds.max.y,center.z);
    }else if(item.fit==='cone'){
      object.scale.setScalar(size.x*1.5);
      object.position.set(center.x,bounds.max.y-size.y*.32,center.z);
    }else if(item.fit==='teapot'){
      // The body, rather than the handle/spout bounds, encloses the head.
      object.scale.set(size.x*.65,size.y*.83,size.z*.65);
      object.position.set(center.x,center.y+size.y*.26,center.z);
    }else{
      object.scale.set(size.x*1.12/1.28793,size.x*1.12/1.28793,size.z*1.07/1.0158).multiplyScalar(.92);
      object.position.set(center.x,bounds.max.y-size.y*.27,center.z+.1781*object.scale.z);
    }
    object.updateMatrixWorld(true);
    bone.attach(object);
  }
}

const creationModels=new Map();

function prepareCreationMaterials(root){
  root.traverse(part=>{
    if(!part.isMesh)return;
    part.castShadow=true;
    part.receiveShadow=true;
    part.frustumCulled=false;
    for(const material of Array.isArray(part.material)?part.material:[part.material]){
      if(!material)continue;
      material.side=T.DoubleSide;
      if(material.isMeshStandardMaterial||material.isMeshPhysicalMaterial){
        if(!material.metalnessMap)material.metalness=Math.min(material.metalness,.1);
        if(!material.roughnessMap)material.roughness=Math.min(material.roughness,.85);
        material.envMapIntensity=1;
      }
      material.needsUpdate=true;
    }
  });
}

function measure(object){
  object.updateMatrixWorld(true);
  object.traverse(part=>{if(part.isSkinnedMesh)part.skeleton.update();});
  return new T.Box3().setFromObject(object,true);
}

function usable(box){
  if(box.isEmpty())return false;
  const size=box.getSize(new T.Vector3());
  return [size.x,size.y,size.z].every(Number.isFinite)&&Math.max(size.x,size.y,size.z)>1e-6;
}

function creationModel(id){
  if(!creationModels.has(id)){
    creationModels.set(id,new GLTFLoader().loadAsync(creationModelUrl(id)).then(gltf=>{
      prepareCreationMaterials(gltf.scene);
      return gltf.scene;
    }).catch(()=>{creationModels.delete(id);return null;}));
  }
  return creationModels.get(id);
}

function fitToHead(object,head){
  const headSize=head.getSize(new T.Vector3()),headCenter=head.getCenter(new T.Vector3());
  const box=measure(object);
  if(!usable(box))return false;
  const size=box.getSize(new T.Vector3()),center=box.getCenter(new T.Vector3()).sub(object.position);
  const bottom=box.min.y-object.position.y;
  const scale=headSize.x*1.1/Math.max(size.x,size.z,size.y*.5,1e-6);
  object.scale.multiplyScalar(scale);
  object.position.set(headCenter.x-center.x*scale,head.max.y-headSize.y*.2-bottom*scale,headCenter.z-center.z*scale);
  object.updateMatrixWorld(true);
  return true;
}

function fitToBody(object,model,torso){
  const torsoSize=torso.getSize(new T.Vector3()),torsoCenter=torso.getCenter(new T.Vector3());
  const box=measure(object);
  if(!usable(box))return false;
  const size=box.getSize(new T.Vector3());
  const longest=Math.max(size.x,size.y,size.z);
  const ratio=longest/Math.max(torsoSize.y,1e-6);
  if(ratio<.3||ratio>3){
    object.scale.multiplyScalar(torsoSize.y*1.1/longest);
    const moved=measure(object);
    const from=model.worldToLocal(moved.getCenter(new T.Vector3()));
    const to=model.worldToLocal(torsoCenter.clone());
    object.position.add(to.sub(from));
  }
  object.updateMatrixWorld(true);
  return true;
}

export async function attachCreationAccessories(model,parts,ids=[]){
  const revision=(model.userData.creationRevision||0)+1;
  model.userData.creationRevision=revision;
  const infos=(await loadCreationInfos(ids)).filter(info=>info.kind==='accessory');
  const loaded=await Promise.all(infos.map(async info=>[info,await creationModel(info.id)]));
  if(model.userData.creationRevision!==revision)return;
  const old=[];
  model.traverse(part=>{if(part.userData.creationId)old.push(part);});
  for(const part of old)part.removeFromParent();
  if(!parts.head)return;
  model.updateWorldMatrix(true,true);
  const head=new T.Box3().setFromObject(parts.head);
  const torso=new T.Box3().setFromObject(parts.torso||parts.head);
  for(const [info,source] of loaded){
    if(!source)continue;
    const object=clone(source);
    object.userData.creationId=info.id;
    if(info.attach==='head'){
      if(!fitToHead(object,head))continue;
      (model.getObjectByName('Neck')||parts.head).attach(object);
    }else{
      model.add(object);
      if(!fitToBody(object,model,torso)){object.removeFromParent();continue;}
      (model.getObjectByName('TorsoJoint')||model).attach(object);
    }
  }
}
