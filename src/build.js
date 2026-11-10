import {prepareAssetRegistry} from './asset-registry.js';
import {PlaceAssetError, preparePlaceMedia} from './classic-media.js';
import {archived,countWorldParts,loadWorld,PAGE_TYPE,pagedResponse,readPagedUpload,storeWorld,UPLOAD_TYPE} from './world-pages.js';
import {verifyClassicImages} from './classic-png.js';
import {minimumStudioFormat} from './studio-world.js';
import {canBuild} from './build-access.js';
import {communityRestriction,restrictionResponse} from './community-policy.js';
import {ensurePlaceIds,nextPlaceId,placeURL} from './place-ids.js';
import {renderBuildPage} from './build-page.js';
import {cleanBuildName,cleanBuildWorld,newBuildWorld,MAX_BUILD_BYTES} from './build-model.js';
import {canVisitBuild,buildAccessQuery,buildSummary,handleBuildCollaboration,handleBuildStatus,ensureBuildIndexes} from './build-collaboration.js';
import {writePublication,startPreview,previewMap,stopPreview,internalPlace} from './place-publications.js';
import {applyBuildChanges} from './build-operations.js';

const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'};
const reply=(data,status=200)=>Response.json(data,{status,headers});
const maxStudioFormat = 5;
// Legacy editors may discard fields they did not understand. A revision alone
// is insufficient when a document contains scripts the editor never displayed.
const compatibleScriptWrite=(v2,world)=>({
  ...(!v2 && !Object.hasOwn(world,'scripts') ? {'world.scripts.0':{$exists:false}} : {}),
  ...(!Object.hasOwn(world,'classicPlace') ? {'world.classicPlace':{$exists:false}} : {})
});
const denied=()=>new Response('Not found',{status:404,headers});
export function buildPath(path) {
  try {for(let i=0;i<3&&path.includes('%');i++)path=decodeURIComponent(path);}catch{return '';}
  path=path.replace(/\/+/g,'/');
  return /^\/(?:api\/)?build(?:\/|$)/i.test(path)?path:'';
}
async function readBody(request) {
  if(request.headers.get("content-type")===UPLOAD_TYPE)return readPagedUpload(request);
  if(request.headers.get('content-type')?.split(';')[0].trim()!=='application/json')throw Error('Expected JSON.');
  const reader=request.body?.getReader();if(!reader)throw Error('Missing request body.');
  const chunks=[];let length=0;
  for(;;){const {value,done}=await reader.read();if(done)break;length+=value.byteLength;if(length>MAX_BUILD_BYTES){await reader.cancel();throw Error('JSON uploads exceed 5.5 MB. Use the current Studio to upload a paged place.');}chunks.push(value);}
  const data=new Uint8Array(length);let offset=0;for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.length;}
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data));
}
async function validatedWorld(value) {
  const world=cleanBuildWorld(value);
  if(world.classicPlace)await verifyClassicImages(world.classicPlace.images);
  return world;
}
export async function handleBuild(request,env,getUser,database) {
  const useDatabase=(env,callback)=>database(env,async db=>{await ensureBuildIndexes(db);return callback(db);});
  if(new URL(request.url).pathname==='/api/build/internal/status')return handleBuildStatus(request,env,useDatabase,readBody);
  const internal = /^\/api\/build\/internal\/(publication|preview)$/.exec(new URL(request.url).pathname);
  if(internal)return internalPlace(request,env,database,readBody,internal[1]==='preview');
  const user=await getUser(request,env);
  if(!canVisitBuild(user))return denied();
  const restriction=communityRestriction(user,env);
  if(restriction)return new URL(request.url).pathname.startsWith('/api/')?restrictionResponse(restriction):new Response(null,{status:303,headers:{Location:'/account?restricted='+restriction.code,'Cache-Control':'no-store'}});
  const url=new URL(request.url), incoming=buildPath(url.pathname), method=request.method;
  const version=/^\/api\/build\/v([2345])\/games(?=\/|$)/.exec(incoming);
  const studioFormat=version?Number(version[1]):2;
  const path=version?incoming.replace(version[0],'/api/build/games'):incoming;
  const v2=Boolean(version);
  const formatFilter={$or:[{requiredStudioFormat:{$exists:false}},{requiredStudioFormat:{$lte:studioFormat}}]};
  const upgrade=()=>reply({error:'Open this place in a Studio version that supports its saved object format.',code:'STUDIO_UPGRADE'},409);

  if(!['GET','HEAD','POST','PUT'].includes(method))return reply({error:'Method not allowed.'},405);
  if(method==='POST'||method==='PUT') {
    if(request.headers.get('Origin')!==url.origin || request.headers.get('Sec-Fetch-Site')==='cross-site')return reply({error:'Forbidden.'},403);
  }
  if(path.startsWith('/build')) {
    if(!['GET','HEAD'].includes(method))return reply({error:'Method not allowed.'},405);
    if(/^\/build(?:\/|\/index.html)?$/.test(path)){
      let server='';try{const value=new URL(env.MULTIPLAYER_URL);if(value.protocol==='wss:'&&!value.username&&!value.password)server=value.origin;}catch{}
      return new Response(method==='HEAD'?null:renderBuildPage(),{headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' data: blob: "+server+"; media-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"}});
    }
    if(!/^\/build\/(?:hub\.js|client\.js|dashboard\.js|loading\.js|packages\.js|build\.css|assets\/[\w.-]+)$/.test(path))return denied();
    const response=await env.ASSETS.fetch(new Request(new URL(path,url),request));
    const h=new Headers(response.headers);for(const [key,value] of Object.entries(headers))h.set(key,value);
    return new Response(method==='HEAD'?null:response.body,{status:response.status,headers:h});
  }
  if(/^\/api\/build\/(?:dashboard|requestable|invite|request|invitations\/[^/]+\/respond)$/.test(path)||/^\/api\/build\/games\/[a-f0-9-]{36}\/(?:team|remove-editor)$/.test(path)){
    try{return await handleBuildCollaboration(request,env,user,useDatabase,readBody);}catch(error){if(error instanceof SyntaxError)return reply({error:'Invalid request.'},400);throw error;}
  }
  const playTest = /^\/api\/build\/games\/([a-f0-9-]{36})\/preview$/.exec(path);
  if (playTest && method === 'POST') {
    let name, world;
    try { const data = await readBody(request); name=cleanBuildName(data.name); world=await validatedWorld(data.world); }
    catch(error){return reply({error:error.message},400);}
    if(minimumStudioFormat(world)>studioFormat)return upgrade();
    return database(env,db=>startPreview(db,user,playTest[1],name,world,studioFormat));
  }
  const preview = /^\/api\/build\/previews\/([a-f0-9-]{36})(\/stop)?$/.exec(path);
  if (preview) {
    if (!preview[2] && method==='GET')return database(env,db=>previewMap(db,preview[1],user.playerId,env));
    if (preview[2] && method==='POST')return database(env,db=>stopPreview(db,preview[1],user.playerId));
    return reply({error:'Method not allowed.'},405);
  }
  const changes=/^\/api\/build\/games\/([a-f0-9-]{36})\/edits$/.exec(path);
  if(changes&&method==='POST'){
    let body;try{body=await readBody(request);if(!/^[a-zA-Z0-9_-]{1,64}$/.test(body.operationId||''))throw Error('Invalid edit ID.');}catch(error){return reply({error:error.message},400);}
    return useDatabase(env,async db=>{
      const games=db.collection('privateBuildGames');
      for(let attempt=0;attempt<4;attempt++){
        const current=await games.findOne({id:changes[1],...buildAccessQuery(user)});if(!current)return denied();
        if((current.requiredStudioFormat??2)>studioFormat)return upgrade();
        if(archived(current.world))current.world=await loadWorld(db,current.world);
        const operationId=user.playerId+':'+body.operationId;
        if(current.operations?.includes(operationId))return reply({maxStudioFormat,studioFormat,...buildSummary(current,user),world:current.world,saved:true});
        if(current.world?.classicPlace)return reply({error:'Save the full classic place from Studio to edit this project.',code:'FULL_PLACE_REQUIRED'},409);
        let world;try{world=applyBuildChanges(current.world,body.edits);}catch(error){return reply({error:error.message,code:error.code||'INVALID_EDIT'},error.code?409:400);}
        if(minimumStudioFormat(world)>studioFormat)return upgrade();
        const now=new Date(),result=await games.updateOne({_id:current._id,revision:current.revision,...buildAccessQuery(user)},{$set:{world:await storeWorld(db,world),requiredStudioFormat:minimumStudioFormat(world),partCount:countWorldParts(world),updatedAt:now,operations:[...(current.operations||[]).slice(-99),operationId]},$inc:{revision:1}});
        if(result.matchedCount)return reply({maxStudioFormat,studioFormat,...buildSummary({...current,world,revision:current.revision+1,updatedAt:now},user),world,saved:true});
      }
      return reply({error:'Other editors are saving. Please retry.',code:'SAVE_BUSY'},409);
    });
  }
  const publication=/^\/api\/build\/games\/([a-f0-9-]{36})\/publish$/.exec(path);
  if(publication&&method==='POST'){
    let body,name,world,thumbnail;
    try{body=await readBody(request);name=cleanBuildName(body.name);world=await validatedWorld(body.world);if(!Number.isSafeInteger(body.revision)||body.revision<1)throw Error('Invalid save revision.');thumbnail=body.thumbnail;if(typeof thumbnail!=='string'||thumbnail.length>400000||!/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(thumbnail))throw Error('A map thumbnail is required.');const bytes=Uint8Array.from(atob(thumbnail.split(',')[1]),c=>c.charCodeAt(0));if(bytes.length<24||bytes[0]!==137||String.fromCharCode(...bytes.slice(1,4))!=='PNG')throw Error('Invalid map thumbnail.');const view=new DataView(bytes.buffer);if(view.getUint32(16)>640||view.getUint32(20)>360)throw Error('Map thumbnail is too large.');thumbnail=thumbnail.split(',')[1];}catch(error){return reply({error:error.message},400);}
    if(minimumStudioFormat(world)>studioFormat)return upgrade();
    return useDatabase(env,async db=>{await ensurePlaceIds(db);if(Object.keys(world.classicPlace?.images||{}).length)await prepareAssetRegistry(db);const session=db.client.startSession();try{return await session.withTransaction(async()=>{
      const actor=await db.collection('users').findOne({_id:user._id},{session});if(!canVisitBuild(actor)||actor.playerId!==user.playerId)return denied();
      const id=publication[1],now=new Date(),games=db.collection('privateBuildGames');
      if(!await games.findOne({_id:user.playerId+':'+id,owner:user.playerId},{session,projection:{id:1}}))return denied();
      if(!await games.findOne({_id:user.playerId+':'+id,owner:user.playerId,revision:body.revision,...formatFilter,...compatibleScriptWrite(v2,body.world)},{session,projection:{id:1}}))return reply({error:'Reopen this game in the current Studio to review its scripts and latest revision before publishing.',code:'SAVE_CONFLICT'},409);
      const existing=await db.collection('publishedGames').findOne({_id:id},{session});
      const playable=await preparePlaceMedia(db,world,actor,existing,session);
      const stored=await storeWorld(db,playable,session);
      const changed=await games.updateOne({_id:user.playerId+':'+id,owner:user.playerId,revision:body.revision,...formatFilter,...compatibleScriptWrite(v2,body.world)},{$set:{name,world:stored,requiredStudioFormat:minimumStudioFormat(world),partCount:countWorldParts(world),updatedAt:now,publishedAt:now},$inc:{revision:1}},{session});
      if(!changed.matchedCount)return reply({error:'Reopen this game in the current Studio to review its scripts and latest revision before publishing.',code:'SAVE_CONFLICT'},409);
      const placeId=existing?.placeId||await nextPlaceId(db,session);
      await writePublication(db,session,existing,{id,placeId,revision:body.revision+1,name,world:playable,partCount:countWorldParts(world),thumbnail,owner:user.playerId,creator:user.username,publishedAt:now},stored);
      return reply({maxStudioFormat,studioFormat,published:true,saved:true,revision:body.revision+1,url:placeURL({placeId,name}),placeId});
    },{readConcern:{level:'snapshot'},writeConcern:{w:'majority'},maxCommitTimeMS:10000});}catch(error){if(error instanceof PlaceAssetError)return reply({error:error.message},400);throw error;}finally{await session.endSession();}});
  }
  const match=/^\/api\/build\/games(?:\/([a-f0-9-]{36}))?$/.exec(path);
  if(!match)return denied();
  const id=match[1],owner=user.playerId;
  if(method==='GET'||method==='HEAD')return useDatabase(env,async db=>{
    const games=db.collection('privateBuildGames');
    if(!id){const list=await games.find({owner},{projection:{world:0}}).sort({updatedAt:-1}).limit(100).toArray();return reply({maxStudioFormat,studioFormat,games:list.map(g=>buildSummary(g,user)),canCreate:canBuild(user)});}
    const game=await games.findOne({id,...buildAccessQuery(user)},{projection:{world:0}});
    if(!game)return denied();
    if(Number(url.searchParams.get('revision'))===game.revision)return reply({maxStudioFormat,studioFormat,...buildSummary(game,user),changed:false});
    const full=await games.findOne({id,...buildAccessQuery(user)});
    if(!full)return denied();
    const details={maxStudioFormat,studioFormat,...buildSummary(full,user)};
    if(archived(full.world) && request.headers.get("accept")?.includes(PAGE_TYPE))return pagedResponse(db,full.world,details);
    return reply({...details,world:await loadWorld(db,full.world)});
  });
  let body,name,world;
  try{body=await readBody(request);name=cleanBuildName(body.name);if(method==='PUT'){world=await validatedWorld(body.world);if(!Number.isSafeInteger(body.revision)||body.revision<1)throw Error('Invalid save revision.');}}
  catch(error){return reply({error:error.message==='Unexpected end of JSON input'?'Invalid game data.':error.message},400);}
  return useDatabase(env,async db=>{
    const games=db.collection('privateBuildGames'),now=new Date();
    if(method==='POST'&&!id){
      if(!canBuild(user))return reply({error:'You can edit games you are invited to. Creating a new game is not enabled for this account.'},403);
      if(await games.countDocuments({owner})>=100)return reply({error:'You can keep up to 100 private games.'},409);
      const newId=crypto.randomUUID(),world=newBuildWorld();
      const game={_id:owner+':'+newId,id:newId,owner,creator:user.username,collaborators:[],name,world,partCount:countWorldParts(world),revision:1,createdAt:now,updatedAt:now};
      await games.insertOne(game);return reply({maxStudioFormat,studioFormat,...buildSummary(game,user),world},201);
    }
    if(method==='PUT'&&id){
      if(minimumStudioFormat(world)>studioFormat)return upgrade();
      if(!await games.findOne({_id:owner+':'+id,owner,revision:body.revision},{projection:{id:1}}))return reply({error:'Reopen the latest revision before saving.',code:'SAVE_CONFLICT'},409);
      const result=await games.updateOne({_id:owner+':'+id,owner,revision:body.revision,...formatFilter,...compatibleScriptWrite(v2,body.world)},{$set:{name,world:await storeWorld(db,world),requiredStudioFormat:minimumStudioFormat(world),partCount:countWorldParts(world),updatedAt:now},$inc:{revision:1}});
      if(!result.matchedCount)return reply({error:'Export your copy, then reopen this game in the current Studio to review its scripts and latest revision.',code:'SAVE_CONFLICT'},409);
      return reply({maxStudioFormat,studioFormat,id,name,revision:body.revision+1,partCount:countWorldParts(world),updatedAt:now,saved:true});
    }
    return reply({error:'Method not allowed.'},405);
  });
}
