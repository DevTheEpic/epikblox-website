import {inputOf} from './account-email.js';
import {ensureDatabaseSetup} from './database-setup.js';
import {GAMES} from '../epikblox-blank/public/game-definitions.js';
export function presenceGameURL(value,origin){
 try{
  const url=new URL(value,origin);if(url.origin!==origin||/[\\\u0000-\u0020]/.test(value))return null;
  const path=url.pathname.replace(/^\/new(?=\/)/,'').replace(/\/$/,'');
  for(const game of Object.values(GAMES))if(path===game.play.replace(/\/$/,''))return game.play;
  const match=/^\/play\/community\/([1-9][0-9]{0,14})(?:\/[^/]+)?$/.exec(path);
  return match?'/games/'+match[1]:null;
 }catch{return null;}
}
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
export function presenceState(rows,now=Date.now()){
 const recent=rows.filter(row=>new Date(row.expiresAt).getTime()>now);
 return recent.some(row=>row.playing===true)?'playing':recent.length?'online':'offline';
}
export async function handlePresence(request,env,getUser,useDatabase){
 if(!['GET','POST'].includes(request.method))return reply({error:'Use GET or POST.'},405);
 if(request.method==='POST'&&request.headers.get('Origin')!==new URL(request.url).origin)return reply({error:'Forbidden.'},403);
 const user=await getUser(request,env);if(!user?.playerId)return reply({error:'Log in first.'},401);
 let input;
 if(request.method==='POST'){
  if(request.headers.get('Content-Type')?.split(';')[0]!=='application/json')return reply({error:'Expected JSON.'},415);
  try{input=await inputOf(request);}catch{return reply({error:'Invalid presence.'},400);}
  if(!/^[a-f0-9-]{36}$/.test(input.clientId||'')||typeof input.playing!=='boolean'||(input.closed!==undefined&&typeof input.closed!=='boolean'))return reply({error:'Invalid presence.'},400);
 }
 return useDatabase(env,async db=>{
  const records=db.collection('playerPresence');
  await ensureDatabaseSetup(db,'presence-v1',()=>Promise.all([records.createIndex({expiresAt:1},{expireAfterSeconds:0,name:'presence_expiry'}),records.createIndex({playerId:1,expiresAt:1},{name:'presence_players'})]));
  const now=new Date();
  if(input){
   const _id=user.playerId+':'+input.clientId;
   let gameURL=input.playing?presenceGameURL(request.headers.get('Referer')||'',new URL(request.url).origin):null;
   if(gameURL?.startsWith('/games/')&&!await db.collection('publishedGames').findOne({placeId:Number(gameURL.split('/').at(-1))},{projection:{_id:1}}))gameURL=null;
   await records.updateOne({_id},{$set:{playerId:user.playerId,playing:input.playing,gameURL,expiresAt:new Date(now.getTime()+(input.closed?0:90000))}},{upsert:true});
   return reply({ok:true});
  }
  // Only accepted friends are returned; never expose sessions or network data.
  const friends=await db.collection('friendships').find({members:user.playerId,status:'accepted'}).limit(1000).toArray();
  const ids=[...new Set(friends.flatMap(row=>row.members).filter(id=>id!==user.playerId))];
  const active=ids.length?await records.find({playerId:{$in:ids},expiresAt:{$gt:now}},{projection:{playerId:1,playing:1,expiresAt:1}}).limit(4000).toArray():[];
  return reply({players:ids.map(playerId=>({playerId,state:presenceState(active.filter(row=>row.playerId===playerId),now.getTime())}))});
 });
}
