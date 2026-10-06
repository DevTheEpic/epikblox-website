import {canBuild} from './build-access.js';
import {ensurePlaceIds,nextPlaceId,placeURL} from './place-ids.js';
import {renderBuildPage} from './build-page.js';
import {cleanBuildName,cleanBuildWorld,newBuildWorld,MAX_BUILD_BYTES} from './build-model.js';

const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'};
const reply=(data,status=200)=>Response.json(data,{status,headers});
const denied=()=>new Response('Not found',{status:404,headers});
export function buildPath(path) {
  try {for(let i=0;i<3&&path.includes('%');i++)path=decodeURIComponent(path);}catch{return '';}
  path=path.replace(/\/+/g,'/');
  return /^\/(?:api\/)?build(?:\/|$)/i.test(path)?path:'';
}
async function readBody(request) {
  if(request.headers.get('content-type')?.split(';')[0].trim()!=='application/json')throw Error('Expected JSON.');
  const reader=request.body?.getReader();if(!reader)throw Error('Missing request body.');
  const chunks=[];let length=0;
  for(;;){const {value,done}=await reader.read();if(done)break;length+=value.byteLength;if(length>MAX_BUILD_BYTES){await reader.cancel();throw Error('This game is too large to save.');}chunks.push(value);}
  const data=new Uint8Array(length);let offset=0;for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.length;}
  return JSON.parse(new TextDecoder().decode(data));
}
const publicGame=game=>({id:game.id,name:game.name,revision:game.revision,partCount:game.world?.parts?.length??game.partCount??0,updatedAt:game.updatedAt});
export async function handleBuild(request,env,getUser,useDatabase) {
  const user=await getUser(request,env);
  if(!canBuild(user))return denied();
  const url=new URL(request.url),path=buildPath(url.pathname),method=request.method;
  if(!['GET','HEAD','POST','PUT'].includes(method))return reply({error:'Method not allowed.'},405);
  if(method==='POST'||method==='PUT') {
    if(request.headers.get('Origin')!==url.origin || request.headers.get('Sec-Fetch-Site')==='cross-site')return reply({error:'Forbidden.'},403);
  }
  if(path.startsWith('/build')) {
    if(!['GET','HEAD'].includes(method))return reply({error:'Method not allowed.'},405);
    if(/^\/build(?:\/|\/index.html)?$/.test(path))return new Response(method==='HEAD'?null:renderBuildPage(),{headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"}});
    if(!/^\/build\/(?:hub\.js|client\.js|build\.css|assets\/[\w.-]+)$/.test(path))return denied();
    const response=await env.ASSETS.fetch(new Request(new URL(path,url),request));
    const h=new Headers(response.headers);for(const [key,value] of Object.entries(headers))h.set(key,value);
    return new Response(method==='HEAD'?null:response.body,{status:response.status,headers:h});
  }
  const publication=/^\/api\/build\/games\/([a-f0-9-]{36})\/publish$/.exec(path);
  if(publication&&method==='POST'){
    let body,name,world,thumbnail;
    try{body=await readBody(request);name=cleanBuildName(body.name);world=cleanBuildWorld(body.world);if(!Number.isSafeInteger(body.revision)||body.revision<1)throw Error('Invalid save revision.');thumbnail=body.thumbnail;if(typeof thumbnail!=='string'||thumbnail.length>400000||!/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(thumbnail))throw Error('A map thumbnail is required.');const bytes=Uint8Array.from(atob(thumbnail.split(',')[1]),c=>c.charCodeAt(0));if(bytes.length<24||bytes[0]!==137||String.fromCharCode(...bytes.slice(1,4))!=='PNG')throw Error('Invalid map thumbnail.');const view=new DataView(bytes.buffer);if(view.getUint32(16)>640||view.getUint32(20)>360)throw Error('Map thumbnail is too large.');thumbnail=thumbnail.split(',')[1];}catch(error){return reply({error:error.message},400);}
    return useDatabase(env,async db=>{await ensurePlaceIds(db);const session=db.client.startSession();try{return await session.withTransaction(async()=>{
      const actor=await db.collection('users').findOne({_id:user._id},{session});if(!canBuild(actor)||actor.playerId!==user.playerId)return denied();
      const id=publication[1],now=new Date(),games=db.collection('privateBuildGames');
      const changed=await games.updateOne({_id:user.playerId+':'+id,owner:user.playerId,revision:body.revision},{$set:{name,world,partCount:world.parts.length,updatedAt:now,publishedAt:now},$inc:{revision:1}},{session});
      if(!changed.matchedCount)return reply({error:'This game changed in another tab. Reopen it before publishing.',code:'SAVE_CONFLICT'},409);
      const existing=await db.collection('publishedGames').findOne({_id:id},{session});
      const placeId=existing?.placeId||await nextPlaceId(db,session);
      await db.collection('publishedGames').updateOne({_id:id},{$set:{id,placeId,revision:body.revision+1,name,world,partCount:world.parts.length,thumbnail,owner:user.playerId,creator:user.username,publishedAt:now}},{upsert:true,session});
      return reply({published:true,saved:true,revision:body.revision+1,url:placeURL({placeId,name}),placeId});
    },{readConcern:{level:'snapshot'},writeConcern:{w:'majority'},maxCommitTimeMS:10000});}finally{await session.endSession();}});
  }
  const match=/^\/api\/build\/games(?:\/([a-f0-9-]{36}))?$/.exec(path);
  if(!match)return denied();
  const id=match[1],owner=user.playerId;
  if(method==='GET'||method==='HEAD')return useDatabase(env,async db=>{
    const games=db.collection('privateBuildGames');
    if(!id){const list=await games.find({owner},{projection:{world:0}}).sort({updatedAt:-1}).limit(100).toArray();return reply({games:list.map(publicGame)});}
    const game=await games.findOne({_id:owner+':'+id,owner});
    return game?reply({...publicGame(game),world:game.world}):denied();
  });
  let body,name,world;
  try{body=await readBody(request);name=cleanBuildName(body.name);if(method==='PUT'){world=cleanBuildWorld(body.world);if(!Number.isSafeInteger(body.revision)||body.revision<1)throw Error('Invalid save revision.');}}
  catch(error){return reply({error:error.message==='Unexpected end of JSON input'?'Invalid game data.':error.message},400);}
  return useDatabase(env,async db=>{
    const games=db.collection('privateBuildGames'),now=new Date();
    if(method==='POST'&&!id){
      if(await games.countDocuments({owner})>=100)return reply({error:'You can keep up to 100 private games.'},409);
      const newId=crypto.randomUUID(),world=newBuildWorld();
      const game={_id:owner+':'+newId,id:newId,owner,name,world,partCount:world.parts.length,revision:1,createdAt:now,updatedAt:now};
      await games.insertOne(game);return reply({...publicGame(game),world},201);
    }
    if(method==='PUT'&&id){
      const result=await games.updateOne({_id:owner+':'+id,owner,revision:body.revision},{$set:{name,world,partCount:world.parts.length,updatedAt:now},$inc:{revision:1}});
      if(!result.matchedCount)return reply({error:'This game changed in another tab. Export your copy before reopening it.',code:'SAVE_CONFLICT'},409);
      return reply({id,name,revision:body.revision+1,partCount:world.parts.length,updatedAt:now,saved:true});
    }
    return reply({error:'Method not allowed.'},405);
  });
}

