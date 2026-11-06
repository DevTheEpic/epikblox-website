import {ensureDatabaseSetup} from './database-setup.js';
import {inspectPackageFile} from '../epikblox-blank/public/package-file.js';
import {BASE2_ID} from './avatar-rig.js';
export const EXPERIMENTAL_PACKAGES=Object.freeze([{id:BASE2_ID,name:'base2',rig:'R15'}]);
const oldIds=['a8710001-0000-4000-8000-000000000001','a8710002-0000-4000-8000-000000000002'];
export async function ensureExperimentalPackages(db,env){
 if(!env.ASSETS)return;
 await ensureDatabaseSetup(db,'experimental-packages90',async()=>{
  const migrations=db.collection('content_migrations');if(await migrations.findOne({_id:'experimental-packages90'}))return;
  const owner=await db.collection('users').findOne({playerId:4,username:'Bustus'});if(!owner)return;
  const existing=await db.collection('creations').findOne({_id:BASE2_ID});if(existing&&String(existing.ownerId)!==String(owner._id))throw Error('Package ID conflict');
  const previouslyPublished=await migrations.findOne({_id:'experimental-packages88'});
  if((existing&&!existing.removed)||(!existing&&!previouslyPublished)){const r=await env.ASSETS.fetch(new Request('https://epikblox.invalid/assets/bodies90/base2.glb'));if(!r.ok)throw Error('Replacement package unavailable');const bytes=new Uint8Array(await r.arrayBuffer());inspectPackageFile(bytes);let data='';for(let i=0;i<bytes.length;i+=8192)data+=String.fromCharCode(...bytes.subarray(i,i+8192));const content={type:'model/gltf-binary',size:bytes.length,data:btoa(data),updatedAt:new Date(),contentRevision:90};await db.collection('creations').updateOne({_id:BASE2_ID},{$set:content,...(!existing?{$setOnInsert:{ownerId:owner._id,ownerName:owner.username,kind:'package',name:'base2',rig:'R15',createdAt:new Date()}}:{})},{upsert:!existing});}

  // Remove only the two explicitly replaced creations and their inventory links.
  for(const id of oldIds){await db.collection('creations').deleteOne({_id:id,ownerId:owner._id});}
  await db.collection('users').updateMany({},{$pull:{'data.ownedItems':{$in:oldIds},'data.equippedItems':{$in:oldIds}}});
  if(!previouslyPublished)await db.collection('users').updateOne({_id:owner._id},{$addToSet:{'data.ownedItems':BASE2_ID},$unset:{'data.bodyType':''}});
  if(!previouslyPublished&&owner.data?.equippedItems?.includes(oldIds[1]))await db.collection('users').updateOne({_id:owner._id},{$addToSet:{'data.equippedItems':BASE2_ID}});
  await migrations.updateOne({_id:'experimental-packages90'},{$setOnInsert:{completedAt:new Date()}},{upsert:true});
 });
}
