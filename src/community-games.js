import {migratePublishedMedia} from './classic-media.js';
import {archived,hasEmbeddedMedia,loadWorld,PAGE_TYPE,pagedResponse} from './world-pages.js';
import {loadThumbnailTextures} from './thumbnail-textures.js';
import {renderGameThumbnail,THUMBNAIL_VERSION} from './game-thumbnail.js';
import {communityGamePage} from './community-game-page.js';
import {ensurePlaceIds,placeURL,placeSlug,placeGameId} from './place-ids.js';
import {PUBLIC_WORLD_FORMAT, readVersion, restorePublishedMapParts} from './place-publications.js';
import {buildWorldToMap,publicBuildWorld} from './build-model.js';
import {communityAppClient} from './community-access.js';
import {gameOwners} from './game-owners75.js';
const thumbnailJobs=new Map(),thumbnailTextureCache=new WeakMap();
function texturesFor(env){
 if(!env.ASSETS)return Promise.resolve(null);
 if(!thumbnailTextureCache.has(env.ASSETS))thumbnailTextureCache.set(env.ASSETS,loadThumbnailTextures(async path=>{const response=await env.ASSETS.fetch(new Request('https://assets.local'+path));if(!response.ok)throw Error('Missing thumbnail texture');return response.arrayBuffer();}).catch(error=>{thumbnailTextureCache.delete(env.ASSETS);throw error;}));
 return thumbnailTextureCache.get(env.ASSETS);
}
let activeThumbnails=0;
const thumbnailWaiters=[];
async function withThumbnailSlot(render){
 if(activeThumbnails>=2)await new Promise(resolve=>thumbnailWaiters.push(resolve));else activeThumbnails++;
 try{return await render();}finally{const next=thumbnailWaiters.shift();if(next)next();else activeThumbnails--;}
}
async function closeThumbnail(game,info,db,env){
 const revision=game.revision||1;
 if(game.closeThumbnail&&game.closeThumbnailRevision===revision&&game.thumbnailCameraVersion===THUMBNAIL_VERSION)return game.closeThumbnail;
 const key=game.placeId+':'+revision;
 if(!thumbnailJobs.has(key)){
  if(thumbnailJobs.size>=16)throw Error('Thumbnail renderer is busy.');
  const job=withThumbnailSlot(async()=>{const bytes=await renderGameThumbnail(buildWorldToMap(game.world,{name:game.name,gameId:info.gameId}),{textures:await texturesFor(env)});let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));const encoded=btoa(binary);await db.collection('publishedGames').updateOne({_id:game._id,revision:game.revision},{$set:{closeThumbnail:encoded,closeThumbnailRevision:revision,thumbnailCameraVersion:THUMBNAIL_VERSION}});return encoded;}).finally(()=>thumbnailJobs.delete(key));thumbnailJobs.set(key,job);
 }
 return thumbnailJobs.get(key);
}
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const metadata=game=>({id:game.placeId,placeId:game.placeId,gameId:placeGameId(game),ratingId:'community-'+game.placeId,revision:game.revision||1,name:game.name,creator:game.creator,creatorId:Number.isSafeInteger(game.owner)&&game.owner>0?game.owner:null,description:'',partCount:game.partCount??game.world?.parts?.length??0,publishedAt:game.publishedAt,url:placeURL(game),playURL:`/play/community/${game.placeId}/${placeSlug(game.name)}`,thumbnail:'/api/community-games/'+game.placeId+'/thumbnail?camera=3&revision='+(game.revision||1)});
export async function handleCommunityGames(request,env,useDatabase){
 const url=new URL(request.url),path=url.pathname;if(!['GET','HEAD'].includes(request.method))return reply({error:'Use GET.'},405);
 const app=communityAppClient(request,env);
 if(/^\/play\/community\/[1-9][0-9]{0,14}(?:\/[^/]+)?\/?$/.test(path)&&!app)return new Response(null,{status:302,headers:{Location:path.replace('/play/community/','/games/'),'Cache-Control':'no-store'}});

 return useDatabase(env,async db=>{
  await ensurePlaceIds(db);
  if(path==='/api/community-games'){
   const creator=url.searchParams.get('creator');if(creator&&!/^[1-9][0-9]{0,14}$/.test(creator))return reply({error:'Invalid creator.'},400);
   const games=await db.collection('publishedGames').find(creator?{owner:Number(creator)}:{},{projection:{id:1,placeId:1,revision:1,name:1,creator:1,owner:1,partCount:1,publishedAt:1}}).sort({publishedAt:-1}).limit(100).toArray();return reply({games:(await gameOwners(db,games)).map(metadata)});
  }
  const api=/^\/api\/community-games\/([1-9][0-9]{0,14}|[a-f0-9-]{36})(?:\/(thumbnail|map))?\/?$/.exec(path);
  const legacy=/^\/games\/community\/([a-f0-9-]{36})\/?$/.exec(path);
  const page=/^\/(games|play\/community)\/([1-9][0-9]{0,14})(?:\/[^/]+)?\/?$/.exec(path);
  const id=api?.[1]||legacy?.[1]||page?.[2];if(!id)return reply({error:'Not found.'},404);
  let game=await db.collection('publishedGames').findOne(/^\d+$/.test(id)?{placeId:Number(id)}:{_id:id});if(!game)return reply({error:'Game not found.'},404);
  if(api && api[2]!=='thumbnail' && url.searchParams.has('revision')){
   const raw=url.searchParams.get('revision');
   if(!/^[1-9][0-9]{0,14}$/.test(raw))return reply({error:'Invalid game revision.'},400);
   if(Number(raw)!==(game.revision||1)){
    game=await readVersion(db,game,Number(raw));
    if(!game)return reply({error:'This game version is unavailable.'},409);
   }
  }
  let info=metadata(game);
  if(api && !api[2] && url.searchParams.get("summary")==="1")return reply(metadata((await gameOwners(db,[game]))[0]));
  const stored=archived(game.world);
  if (api && api[2]!=='thumbnail') {
    const verifiedPublicHead = game.versioned === true && game.publicWorldFormat === PUBLIC_WORLD_FORMAT;
    if ((!verifiedPublicHead && (stored || game.world?.classicPlace)) || await hasEmbeddedMedia(db,game.world)) {
      const safeWorld = publicBuildWorld(restorePublishedMapParts(await loadWorld(db,game.world)));
      game = await migratePublishedMedia(db,{...game,world:safeWorld});
    }
  }
  if(stored && api?.[2]==="map" && request.headers.get("accept")?.includes(PAGE_TYPE))return pagedResponse(db,game.world,{name:game.name,gameId:info.gameId},"map");
  if(stored && api && !api[2] && !url.searchParams.has("revision") && request.headers.get("accept")?.includes(PAGE_TYPE))return pagedResponse(db,game.world,info);
  if(archived(game.world) && (api && api[2]!=='thumbnail' || api?.[2]==='thumbnail'&&!game.thumbnail))game.world=await loadWorld(db,game.world);
  if(api?.[2]==='thumbnail'){let image=game.thumbnail,fresh=false;if(request.method!=='HEAD' && (!stored||!image)){try{image=await closeThumbnail(game,info,db,env);fresh=true;}catch{console.warn('Close game thumbnail will retry.');}}if(!image)return new Response(null,{status:404});return new Response(request.method==='HEAD'?null:Uint8Array.from(atob(image),c=>c.charCodeAt(0)),{headers:{'Content-Type':'image/png','Cache-Control':fresh?'public,max-age=60':'no-store','X-Content-Type-Options':'nosniff'}});}
  if(api?.[2]==='map'){
   return reply(buildWorldToMap(game.world,{name:game.name,gameId:info.gameId}));
  }
  info=metadata((await gameOwners(db,[game]))[0]);
  if(api)return reply({...info,world:publicBuildWorld(game.world)});
  const canonical=page?.[1]==='play/community'?info.playURL:info.url;
  if(path!==canonical)return new Response(null,{status:302,headers:{Location:canonical,'Cache-Control':'no-store'}});
  if(page?.[1]==='play/community'){
   const source=await env.ASSETS.fetch(new Request(new URL('/play/test/',url),{method:'GET'}));
   if(!source.ok)return reply({error:'Game files are unavailable. Please retry.'},503);
   const html=(await source.text()).replace(/<title>[\s\S]*?<\/title>/,`<title>${escape(game.name)} – EpikBlox</title>`).replace(/data-game="[^"]*"/,`data-community="${game.placeId}" data-creator="${escape(info.creator)}"`).replace(/Crossroads/g,escape(game.name));
   return new Response(request.method==='HEAD'?null:html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
  }
  return new Response(request.method==='HEAD'?null:communityGamePage(info,{app:Boolean(app)}),{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 });
}
