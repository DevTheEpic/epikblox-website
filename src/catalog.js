import {canUseBase2} from './avatar-rig.js';
import {CATALOG_ITEMS,catalogItem} from '../epikblox-blank/public/catalog-items.js';
import {isCreationId,creationIdsOf,CLOTHING_KINDS,CREATION_KINDS,MAX_EQUIPPED_ACCESSORIES} from '../epikblox-blank/public/creations.js';
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const EXCLUSIVE=new Set([...CLOTHING_KINDS,'package']);
export async function handleCatalog(request,env,getUser,useDatabase){
  const path=new URL(request.url).pathname;
  const user=await getUser(request,env);
  if(path==='/api/catalog'){
    if(request.method!=='GET')return reply({error:'Use GET.'},405);
    return reply({items:CATALOG_ITEMS,loggedIn:!!user,owned:user?.data?.ownedItems||[],equipped:user?.data?.equippedItems||[]});
  }
  if(request.method!=='POST')return reply({error:'Use POST.'},405);
  if(request.headers.get('Origin')!==new URL(request.url).origin)return reply({error:'Forbidden.'},403);
  if(!user)return reply({error:'Log in first.'},401);
  if(request.headers.get('Content-Type')?.split(';')[0]!=='application/json')return reply({error:'Expected JSON.'},415);
  const reader=request.body?.getReader();if(!reader)return reply({error:'Missing item.'},400);
  let text='',size=0,input;const decoder=new TextDecoder();
  try{for(;;){const chunk=await reader.read();if(chunk.done)break;size+=chunk.value.byteLength;if(size>1024){await reader.cancel();return reply({error:'Request too large.'},413);}text+=decoder.decode(chunk.value,{stream:true});}input=JSON.parse(text+decoder.decode());}catch{return reply({error:'Invalid JSON.'},400);}finally{reader.releaseLock();}
  const itemId=typeof input?.itemId==='string'?input.itemId:'';
  const builtIn=catalogItem(itemId);
  if(!builtIn&&!isCreationId(itemId))return reply({error:'Item not found.'},404);
  return useDatabase(env,async database=>{
    const users=database.collection('users');
    let item=builtIn;
    if(!item){
      const found=await database.collection('creations').findOne({_id:itemId,kind:{$in:CREATION_KINDS},removed:{$ne:true}},{projection:{kind:1,rig:1}});
      if(!found)return reply({error:'Item not found.'},404);
      item={id:itemId,slot:found.kind,price:0,creation:true,rig:found.rig};
    }
    if(path==='/api/catalog/buy'){
      const result=await users.updateOne({_id:user._id,'data.ownedItems':{$ne:item.id},...(item.price?{'data.bobux':{$gte:item.price}}:{})},{$addToSet:{'data.ownedItems':item.id},...(item.price?{$inc:{'data.bobux':-item.price}}:{}),$set:{updatedAt:new Date()}});
      const current=await users.findOne({_id:user._id},{projection:{'data.ownedItems':1}});
      if(!current)return reply({error:'Account not found.'},401);
      if(!result.matchedCount&&!current.data?.ownedItems?.includes(item.id))return reply({error:'You do not have enough Bobux.'},409);
      return reply({saved:true,owned:current.data?.ownedItems||[]});
    }
    if(path==='/api/avatar/equip'){
      if(input.equipped&&item.rig==='R15'&&!canUseBase2(user))return reply({error:'This experimental package is only available to Bustus.'},403);
      if(typeof input.equipped!=='boolean')return reply({error:'Choose equip or remove.'},400);
      let remove=input.equipped?CATALOG_ITEMS.filter(i=>i.slot===item.slot).map(i=>i.id):[item.id];
      if(item.creation&&input.equipped){
        const now=await users.findOne({_id:user._id},{projection:{'data.equippedItems':1}});
        const ids=creationIdsOf(now?.data?.equippedItems,64).filter(id=>id!==item.id);
        const kinds=new Map(ids.length?(await database.collection('creations').find({_id:{$in:ids}},{projection:{kind:1}}).toArray()).map(row=>[row._id,row.kind]):[]);
        remove=[item.id];
        if(EXCLUSIVE.has(item.slot))remove.push(...ids.filter(id=>kinds.get(id)===item.slot));
        else if(ids.filter(id=>kinds.get(id)==='accessory').length>=MAX_EQUIPPED_ACCESSORIES)return reply({error:`You can wear up to ${MAX_EQUIPPED_ACCESSORIES} uploaded accessories. Remove one first.`},409);
      }
      const result=await users.updateOne({_id:user._id,'data.ownedItems':item.id},[{$set:{'data.equippedItems':{$concatArrays:[{$filter:{input:{$ifNull:['$data.equippedItems',[]]},as:'id',cond:{$not:[{$in:['$$id',remove]}]}}},input.equipped?[item.id]:[]]},updatedAt:'$$NOW'}}]);
      if(!result.matchedCount)return reply({error:'Buy this accessory first.'},403);
      const current=await users.findOne({_id:user._id},{projection:{'data.equippedItems':1}});
      return reply({saved:true,equipped:current?.data?.equippedItems||[]});
    }
    return reply({error:'Not found.'},404);
  });
}
