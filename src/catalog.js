import {CATALOG_ITEMS,catalogItem} from '../epikblox-blank/public/catalog-items.js';
import {isCreationId,CREATION_ID_PATTERN} from '../epikblox-blank/public/creations.js';
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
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
  const item=catalogItem(itemId)||(isCreationId(itemId)?{id:itemId,slot:'shirt',price:0,creation:true}:null);
  if(!item)return reply({error:'Item not found.'},404);
  return useDatabase(env,async database=>{
    const users=database.collection('users');
    if(item.creation&&!await database.collection('creations').countDocuments({_id:item.id,kind:'tshirt'}))return reply({error:'Item not found.'},404);
    if(path==='/api/catalog/buy'){
      const result=await users.updateOne({_id:user._id,'data.ownedItems':{$ne:item.id},...(item.price?{'data.bobux':{$gte:item.price}}:{})},{$addToSet:{'data.ownedItems':item.id},...(item.price?{$inc:{'data.bobux':-item.price}}:{}),$set:{updatedAt:new Date()}});
      const current=await users.findOne({_id:user._id},{projection:{'data.ownedItems':1}});
      if(!current)return reply({error:'Account not found.'},401);
      if(!result.matchedCount&&!current.data?.ownedItems?.includes(item.id))return reply({error:'You do not have enough Bobux.'},409);
      return reply({saved:true,owned:current.data?.ownedItems||[]});
    }
    if(path==='/api/avatar/equip'){
      if(typeof input.equipped!=='boolean')return reply({error:'Choose equip or remove.'},400);
      const remove= input.equipped?CATALOG_ITEMS.filter(i=>i.slot===item.slot).map(i=>i.id):[item.id];
      const result=await users.updateOne({_id:user._id,'data.ownedItems':item.id},[{$set:{'data.equippedItems':{$concatArrays:[{$filter:{input:{$ifNull:['$data.equippedItems',[]]},as:'id',cond:{$not:[item.creation&&input.equipped?{$regexMatch:{input:{$toString:'$$id'},regex:CREATION_ID_PATTERN}}:{$in:['$$id',remove]}]}}},input.equipped?[item.id]:[]]},updatedAt:'$$NOW'}}]);
      if(!result.matchedCount)return reply({error:'Buy this accessory first.'},403);
      const current=await users.findOne({_id:user._id},{projection:{'data.equippedItems':1}});
      return reply({saved:true,equipped:current?.data?.equippedItems||[]});
    }
    return reply({error:'Not found.'},404);
  });
}
