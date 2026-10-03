import {isOwner,activeBan} from './moderation.js';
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
  if(!isOwner(user)||activeBan(user))return denied();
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

