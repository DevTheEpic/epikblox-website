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

function creationModel(id){
  if(!creationModels.has(id)){
    creationModels.set(id,new GLTFLoader().loadAsync(creationModelUrl(id)).then(gltf=>{
      gltf.scene.traverse(part=>{if(part.isMesh){part.castShadow=true;part.receiveShadow=true;part.frustumCulled=false;}});
      return gltf.scene;
    }).catch(()=>{creationModels.delete(id);return null;}));
  }
  return creationModels.get(id);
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
  const headSize=head.getSize(new T.Vector3()),headCenter=head.getCenter(new T.Vector3());
  for(const [info,source] of loaded){
    if(!source)continue;
    const object=clone(source);
    object.userData.creationId=info.id;
    if(info.attach==='head'){
      const box=new T.Box3().setFromObject(object),size=box.getSize(new T.Vector3()),center=box.getCenter(new T.Vector3());
      const scale=headSize.x*1.1/Math.max(size.x,size.z,.0001);
      object.scale.setScalar(scale);
      object.position.set(headCenter.x-center.x*scale,head.max.y-headSize.y*.2-box.min.y*scale,headCenter.z-center.z*scale);
      object.updateMatrixWorld(true);
      (model.getObjectByName('Neck')||parts.head).attach(object);
    }else{
      model.add(object);
      object.updateMatrixWorld(true);
      (model.getObjectByName('TorsoJoint')||model).attach(object);
    }
  }
}
