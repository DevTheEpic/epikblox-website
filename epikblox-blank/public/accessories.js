import {assetBytes} from './asset-loading.js';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {accessoryAnchors,mountAccessory,prepareAccessoryModel,fitCreationAccessory,clearCreationAccessories} from './accessory-anchors.js';
import {CATALOG_ITEMS,catalogItem} from './catalog-items.js';
import {loadCreationInfos,creationModelUrl,creationIdsOf} from './creations.js';

const models=new Map();
const pending=new Map();
export async function prepareAccessories(ids=CATALOG_ITEMS.map(item=>item.id)){
 const wanted=CATALOG_ITEMS.filter(item=>ids.includes(item.id));
 await Promise.all(wanted.map(item=>{
  if(models.has(item.id))return;
  if(!pending.has(item.id))pending.set(item.id,assetBytes(item.model).then(bytes=>new GLTFLoader().parseAsync(bytes,item.model.slice(0,item.model.lastIndexOf('/')+1))).then(gltf=>{
   gltf.scene.traverse(part=>{if(part.isMesh){part.castShadow=true;part.receiveShadow=true;}});models.set(item.id,gltf.scene);
  }).catch(error=>console.warn('Accessory '+item.id+':',error.message)).finally(()=>pending.delete(item.id)));
  return pending.get(item.id);
 }));
 return wanted.every(item=>models.has(item.id));
}

export function attachAccessories(model,parts,ids=[]){
  if(!parts.head)return;
  const anchor=accessoryAnchors(model,parts).head,bone=anchor.bone;
  for(const old of [...bone.children])if(old.userData.accessoryId)old.removeFromParent();
  model.updateWorldMatrix(true,true);
  const bounds=anchor.box;
  const center=bounds.getCenter(new T.Vector3()),size=bounds.getSize(new T.Vector3());
  for(const id of new Set(Array.isArray(ids)?ids:[])){
    const item=catalogItem(id);
    if(!item||!models.has(id))continue;
    fitBuiltinAccessory(model,parts,models.get(id),item);
  }
}
export function fitBuiltinAccessory(model,parts,source,item){
 const anchor=accessoryAnchors(model,parts).head,bounds=anchor.box;
 const center=bounds.getCenter(new T.Vector3()),size=bounds.getSize(new T.Vector3());
    const object=source.clone(true);
    object.userData.accessoryId=item.id;
    object.traverse(part=>{part.userData.avatarAccessory=true;});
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
    mountAccessory(object,anchor);
}

const creationModels=new Map();

function creationModel(id){
  if(!creationModels.has(id)){
    creationModels.set(id,assetBytes(creationModelUrl(id)).then(bytes=>new GLTFLoader().parseAsync(bytes,'/')).then(gltf=>prepareAccessoryModel(gltf.scene))
      .catch(error=>{creationModels.delete(id);console.warn('Accessory could not load:',error.message);return null;}));
  }
  return creationModels.get(id);
}

export async function prepareCreationAccessories(ids=[]){
  const allInfos=await loadCreationInfos(ids),infos=allInfos.filter(info=>info.kind==='accessory');
  const loaded=await Promise.all(infos.map(async info=>[info,await creationModel(info.id)]));
  return {ok:allInfos.length===creationIdsOf(ids).length&&loaded.every(([,source])=>!!source),loaded,infos:allInfos};
}
export function applyCreationAccessories(model,parts,prepared){
  clearCreationAccessories(model);
  for(const [info,source] of prepared.loaded)if(source)fitCreationAccessory(model,parts,source,info);
}
export async function attachCreationAccessories(model,parts,ids=[]){
  const revision=(model.userData.creationRevision||0)+1;model.userData.creationRevision=revision;
  accessoryAnchors(model,parts);
  const prepared=await prepareCreationAccessories(ids);
  if(model.userData.creationRevision!==revision)return false;
  applyCreationAccessories(model,parts,prepared);return prepared.ok;
}
