import {publicMemberFilter} from './players.js';
import {CATALOG_ITEMS} from '../epikblox-blank/public/catalog-items.js';
import {isCreationId,CREATION_KINDS} from '../epikblox-blank/public/creations.js';
import {presentationAssets} from './site-presentation.js';
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
const validId=value=>/^[1-9][0-9]{0,14}$/.test(value)&&Number.isSafeInteger(Number(value));
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function renderInventoryPage(playerId='',title='Inventory'){return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+escape(title)+' – EpikBlox</title><link rel="icon" href="/Epic.ico"><link rel="stylesheet" href="/site.css">'+presentationAssets+'</head><body><div id="shared-header"></div><main class="site-main inventory-page" data-inventory-player="'+playerId+'"><header class="inventory-heading"><div><h1 id="inventory-title">'+escape(title)+'</h1><p>Clothes, accessories and characters in this collection.</p></div><a href="/users/'+playerId+'">View Profile</a></header><div class="inventory-layout"><nav id="inventory-categories" aria-label="Inventory categories"></nav><section aria-labelledby="inventory-category-title"><header class="inventory-toolbar"><h2 id="inventory-category-title">All Items</h2><span id="inventory-total"></span></header><p id="inventory-status" role="status">Loading inventory…</p><ul id="inventory-items" class="inventory-grid"></ul><button id="inventory-more" type="button" hidden>Load more</button><button id="inventory-retry" type="button" hidden>Try again</button></section></div></main><script src="/shared-header.js" defer></script><script type="module" src="/site.js"></script></body></html>';}

export async function handleInventory(request,env,getUser,useDatabase){
 if(!['GET','HEAD'].includes(request.method))return reply({error:'Use GET.'},405);
 const viewer=await getUser(request,env),url=new URL(request.url),api=url.pathname==='/api/inventory';
 if(!viewer)return api?reply({error:'Log in to view inventories.'},401):new Response(null,{status:303,headers:{Location:'/login','Cache-Control':'no-store'}});
 const selected=api?url.searchParams.get('playerId'):url.pathname.match(/^\/users\/([^/]+)\/inventory\/?$/)?.[1];
 if(selected&&!validId(selected))return reply({error:'Invalid player.'},400);
 const playerId=selected?Number(selected):viewer.playerId;
 const kind=url.searchParams.get('category')||'all',after=url.searchParams.get('after')||'';
 if(!['all',...CREATION_KINDS].includes(kind)||after.length>80)return reply({error:'Invalid inventory filter.'},400);
 return useDatabase(env,async db=>{
  const person=await db.collection('users').findOne({...publicMemberFilter(),playerId},{projection:{username:1,playerId:1,'data.ownedItems':1,'data.equippedItems':1}});
  if(!person)return reply({error:'Player not found.'},404);
  if(!api){
   const title=playerId===viewer.playerId?'My Inventory':person.username+"'s Inventory";
   const html=renderInventoryPage(playerId,title);
   return new Response(request.method==='HEAD'?null:html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','X-Robots-Tag':'noindex'}});
  }
  const owned=[...new Set((person.data?.ownedItems||[]).filter(id=>typeof id==='string'))],equipped=new Set(person.data?.equippedItems||[]);
  const builtins=CATALOG_ITEMS.filter(i=>owned.includes(i.id)).map(i=>({id:i.id,name:i.name,kind:'accessory',creator:i.creator?.name||''}));
  const ids=owned.filter(isCreationId);
  // Exclude binary files, owner account IDs and removed assets at the query boundary.
  const creations=ids.length?await db.collection('creations').find({_id:{$in:ids},kind:{$in:CREATION_KINDS},removed:{$ne:true}},{projection:{_id:1,name:1,kind:1,ownerName:1}}).toArray():[];
  const all=[...builtins,...creations.map(i=>({id:i._id,name:i.name,kind:i.kind,creator:i.ownerName||''}))].filter(i=>kind==='all'||i.kind===kind).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  const remaining=all.filter(i=>!after||i.id>after),items=remaining.slice(0,24).map(i=>({...i,equipped:equipped.has(i.id),image:'/api/avatar-image?item='+encodeURIComponent(i.id)}));
  return reply({player:{playerId,username:person.username},self:playerId===viewer.playerId,items,total:all.length,nextCursor:remaining.length>24?items.at(-1).id:null});
 });
}

