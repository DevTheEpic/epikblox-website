import {ensurePlaceIds,placeURL,placeSlug,placeGameId} from './place-ids.js';
import {buildWorldToMap} from './build-model.js';
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const metadata=game=>({id:game.placeId,placeId:game.placeId,gameId:placeGameId(game),revision:game.revision||1,name:game.name,creator:game.creator,partCount:game.partCount??game.world?.parts?.length??0,publishedAt:game.publishedAt,url:placeURL(game),playURL:`/play/community/${game.placeId}/${placeSlug(game.name)}`,thumbnail:'/api/community-games/'+game.placeId+'/thumbnail'});
export async function handleCommunityGames(request,env,useDatabase){
 const url=new URL(request.url),path=url.pathname;if(!['GET','HEAD'].includes(request.method))return reply({error:'Use GET.'},405);
 return useDatabase(env,async db=>{
  await ensurePlaceIds(db);
  if(path==='/api/community-games'){
   const games=await db.collection('publishedGames').find({},{projection:{id:1,placeId:1,revision:1,name:1,creator:1,partCount:1,publishedAt:1}}).sort({publishedAt:-1}).limit(100).toArray();return reply({games:games.map(metadata)});
  }
  const api=/^\/api\/community-games\/([1-9][0-9]{0,14}|[a-f0-9-]{36})(?:\/(thumbnail|map))?\/?$/.exec(path);
  const legacy=/^\/games\/community\/([a-f0-9-]{36})\/?$/.exec(path);
  const page=/^\/(games|play\/community)\/([1-9][0-9]{0,14})(?:\/[^/]+)?\/?$/.exec(path);
  const id=api?.[1]||legacy?.[1]||page?.[2];if(!id)return reply({error:'Not found.'},404);
  const game=await db.collection('publishedGames').findOne(/^\d+$/.test(id)?{placeId:Number(id)}:{_id:id});if(!game)return reply({error:'Game not found.'},404);
  const info=metadata(game);
  if(api?.[2]==='thumbnail'){if(!game.thumbnail)return new Response(null,{status:404});return new Response(request.method==='HEAD'?null:Uint8Array.from(atob(game.thumbnail),c=>c.charCodeAt(0)),{headers:{'Content-Type':'image/png','Cache-Control':'public,max-age=60','X-Content-Type-Options':'nosniff'}});}
  if(api?.[2]==='map'){
   if(url.searchParams.has('revision')&&url.searchParams.get('revision')!==String(info.revision))return reply({error:'This game was updated. Refresh to load the new version.'},409);
   return reply(buildWorldToMap(game.world,{name:game.name,gameId:info.gameId}));
  }
  if(api)return reply({...info,world:game.world});
  const canonical=page?.[1]==='play/community'?info.playURL:info.url;
  if(path!==canonical)return new Response(null,{status:302,headers:{Location:canonical,'Cache-Control':'no-store'}});
  if(page?.[1]==='play/community'){
   const source=await env.ASSETS.fetch(new Request(new URL('/play/test/',url),{method:'GET'}));
   if(!source.ok)return reply({error:'Game files are unavailable. Please retry.'},503);
   const html=(await source.text()).replace(/<title>[\s\S]*?<\/title>/,`<title>${escape(game.name)} – EpikBlox</title>`).replace(/data-game="[^"]*"/,`data-community="${game.placeId}"`).replace(/Crossroads/g,escape(game.name));
   return new Response(request.method==='HEAD'?null:html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
  }
  return new Response(request.method==='HEAD'?null:`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(game.name)} – EpikBlox</title><link rel="icon" href="/Epic.ico"><link rel="stylesheet" href="/site.css"><link rel="stylesheet" href="/community/play.css"></head><body><div id="shared-header"></div><main class="site-main"><h1>${escape(game.name)}</h1><section class="panel"><h2 class="panel-title">By ${escape(game.creator)} · Multiplayer</h2><div class="panel-body"><img class="community-thumbnail" src="${info.thumbnail}" alt="Map preview"><p>WASD to move · Space to jump · Right drag to look · Scroll to zoom</p><a id="play-community" class="button yellow" href="${info.playURL}">Play</a></div></section></main><script src="/shared-header.js" defer></script></body></html>`,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 });
}
