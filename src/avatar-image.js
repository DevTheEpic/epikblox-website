import {accountNameColor} from '../multiplayer-server/name-color.js';
import {bodyTypeFor} from './avatar-rig.js';
import {avatarThumbnail} from './avatar-thumbnail.js';
import {publicMemberFilter,publicProjection} from './players.js';
import {CATALOG_ITEMS} from '../epikblox-blank/public/catalog-items.js';
import {creationIdsOf,isCreationId} from '../epikblox-blank/public/creations.js';
import {materialFor} from '../epikblox-blank/public/avatar-materials.js';
export async function handleAvatarImage(request,env,useDatabase,fetchImage=fetch){
 if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405});
 const url=new URL(request.url),username=url.searchParams.get('user'),itemId=url.searchParams.get('item');
 if(!(username&&/^[a-z0-9_]{3,20}$/i.test(username))&&!(itemId&&(isCreationId(itemId)||CATALOG_ITEMS.some(i=>i.id===itemId))))return new Response(null,{status:400});
 const query=username?'user='+encodeURIComponent(username.toLowerCase()):'item='+itemId;
 if(url.pathname==='/api/avatar-profile')return useDatabase(env,async db=>{
  let user;if(username){user=await db.collection('users').findOne({...publicMemberFilter(),usernameKey:username.toLowerCase()},{projection:publicProjection});if(!user)return new Response(null,{status:404});}
  const profile=user?{username:user.username,playerId:user.playerId,nameColor:user.nameColor || accountNameColor(user.playerId),bodyType:bodyTypeFor(user),bodyColors:user.data?.bodyColors,equippedItems:user.data?.equippedItems||[],face:user.data?.face,material:materialFor(user.username,user.data?.avatarMaterial)}:{equippedItems:[itemId]};
  const ids=creationIdsOf(profile.equippedItems),items=ids.length?await db.collection('creations').find({_id:{$in:ids},removed:{$ne:true}},{projection:{_id:1,name:1,kind:1,fit:1,attach:1,updatedAt:1}}).toArray():[];
  if(itemId&&!CATALOG_ITEMS.some(i=>i.id===itemId)&&!items.length)return new Response(null,{status:404});
  return Response.json({profile,items,catalog:username?false:items[0]?.kind||'accessory'},{headers:{'Cache-Control':'no-store'}});
 });
 const profileURL=new URL(url);profileURL.pathname='/api/avatar-profile';
 const response=await handleAvatarImage(new Request(profileURL,{method:'GET',signal:request.signal}),env,useDatabase,fetchImage);
 if(!response.ok)return response;
 return avatarThumbnail(request,await response.json(),env,fetchImage);
}
