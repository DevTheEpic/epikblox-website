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
  const profile=user?{username:user.username,bodyColors:user.data?.bodyColors,equippedItems:user.data?.equippedItems||[],face:user.data?.face,material:materialFor(user.username,user.data?.avatarMaterial)}:{equippedItems:[itemId]};
  const ids=creationIdsOf(profile.equippedItems),items=ids.length?await db.collection('creations').find({_id:{$in:ids},removed:{$ne:true}},{projection:{_id:1,name:1,kind:1,fit:1,attach:1,updatedAt:1}}).toArray():[];
  if(itemId&&!CATALOG_ITEMS.some(i=>i.id===itemId)&&!items.length)return new Response(null,{status:404});
  return Response.json({profile,items,catalog:username?false:items[0]?.kind||'accessory'},{headers:{'Cache-Control':'no-store'}});
 });
 let server;try{server=new URL(env.MULTIPLAYER_URL);if(server.protocol!=='wss:'||server.username||server.password)throw Error();}catch{return new Response(null,{status:503});}
 server.protocol='https:';server.pathname='/avatar-image';server.search=query;server.hash='';
 let response;try{response=await fetchImage(server,{headers:{Accept:'image/svg+xml',...(request.headers.has('if-none-match')?{'If-None-Match':request.headers.get('if-none-match')}:{})},redirect:'manual',signal:AbortSignal.any([request.signal,AbortSignal.timeout(20000)])});}catch{return new Response(null,{status:503,headers:{'Cache-Control':'no-store','Retry-After':'3'}});}
 if(response.status===304)return new Response(null,{status:304,headers:{ETag:response.headers.get('ETag')||'', 'Cache-Control':'no-cache'}});
 if(!response.ok||!response.headers.get('Content-Type')?.startsWith('image/svg+xml')){await response.body?.cancel();return new Response(null,{status:response.status===404?404:503});}
 const image=new Response(response.body,{headers:{'Content-Type':'image/svg+xml; charset=utf-8','Cache-Control':'no-cache','ETag':response.headers.get('ETag')||'','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox"}});
 return request.method==='HEAD'?new Response(null,{headers:image.headers}):image;
}
