import {ObjectId} from 'mongodb';
import {GAMES} from '../epikblox-blank/public/game-definitions.js';
import {verifyModerationRequest} from '../multiplayer-server/moderation-auth.js';

const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const accountId=value=>typeof value==='string'&&/^[a-f0-9]{24}$/.test(value);
const eventId=value=>typeof value==='string'&&/^[a-f0-9-]{36}$/.test(value);
const gameId=value=>Object.hasOwn(GAMES,value)?value:/^community-[1-9][0-9]{0,14}$/.test(value||'')?value:null;

// Event IDs and all increments commit together. Retrying a server request
// cannot award a second KO or play; browsers cannot submit their own totals.
export async function applyStatsEvents(database,events){
 const accounts=[...new Set(events.flatMap(e=>[e.userId,e.killerId].filter(Boolean)))];
 const users=await database.collection('users').find({_id:{$in:accounts.map(id=>new ObjectId(id))}},{projection:{_id:1}}).toArray();
 const known=new Set(users.map(user=>String(user._id))),session=database.client.startSession();
 try{return await session.withTransaction(async()=>{
  const prior=await database.collection('statsEvents').find({_id:{$in:events.map(e=>e.id)}},{session,projection:{_id:1}}).toArray();
  const seen=new Set(prior.map(e=>e._id));
  const fresh=events.filter(e=>{if(seen.has(e.id))return false;seen.add(e.id);return true;});
  if(!fresh.length)return 0;
  const now=new Date(),valid=fresh.filter(e=>known.has(e.userId));
  await database.collection('statsEvents').insertMany(fresh.map(e=>({_id:e.id,kind:e.kind,userId:e.userId,gameId:e.gameId,createdAt:now})),{session});
  const plays=valid.filter(e=>e.kind==='play');
  const pairs=new Map(plays.map(e=>[e.gameId+':'+e.userId,{_id:e.gameId+':'+e.userId,gameId:e.gameId,userId:e.userId,createdAt:now}]));
  const previous=plays.length?await database.collection('gamePlayers').find({_id:{$in:[...pairs.keys()]}},{session,projection:{_id:1}}).toArray():[];
  for(const row of previous)pairs.delete(row._id);
  if(pairs.size)await database.collection('gamePlayers').insertMany([...pairs.values()],{session});
  const players=new Map(),games=new Map();
  function increment(map,id,field){const row=map.get(id)||{};row[field]=(row[field]||0)+1;map.set(id,row);}
  for(const event of valid){
   if(event.kind==='play'){increment(players,event.userId,'plays');increment(games,event.gameId,'visits');}
   else{increment(players,event.userId,'wipeouts');if(event.killerId!==event.userId&&known.has(event.killerId))increment(players,event.killerId,'kos');}
  }
  for(const pair of pairs.values())increment(games,pair.gameId,'plays');
  const updates=map=>[...map].map(([_id,delta])=>({updateOne:{filter:{_id},update:{$inc:delta,$set:{updatedAt:now}},upsert:true}}));
  if(players.size)await database.collection('playerStats').bulkWrite(updates(players),{session});
  if(games.size)await database.collection('gameStats').bulkWrite(updates(games),{session});
  return valid.length;
 },{readConcern:{level:'snapshot'},writeConcern:{w:'majority'},maxCommitTimeMS:10000});
 }finally{await session.endSession();}
}

export async function handleStatsEvents(request,env,useDatabase){
 if(request.method!=='POST')return reply({error:'Use POST.'},405);
 if(request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json')return reply({error:'Expected JSON.'},415);
 let body='',size=0;const reader=request.body?.getReader(),decoder=new TextDecoder();
 try{
  if(!reader)throw Error();
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>24576){await reader.cancel();throw Error();}body+=decoder.decode(value,{stream:true});}
  body+=decoder.decode();
 }catch{return reply({error:'Invalid request.'},400);}finally{reader?.releaseLock();}
 if(!await verifyModerationRequest(env.MULTIPLAYER_SECRET,body,request.headers,'game-stats'))return reply({error:'Forbidden.'},403);
 let events;
 try{
  const data=JSON.parse(body);events=data.events;
  if(!Array.isArray(events)||!events.length||events.length>32||Object.keys(data).some(key=>key!=='events'))throw Error();
  for(const e of events)if(!e||!eventId(e.id)||!accountId(e.userId)||!gameId(e.gameId)||!['play','death'].includes(e.kind)||
   (e.killerId!=null&&!accountId(e.killerId))||Object.keys(e).some(key=>!['id','userId','gameId','kind','killerId'].includes(key)))throw Error();
 }catch{return reply({error:'Invalid stats events.'},400);}
 try{return await useDatabase(env,async database=>reply({ok:true,recorded:await applyStatsEvents(database,events)}));}
 catch(error){console.error('Game stats save failed:',error.name);return reply({error:'Stats could not save yet.'},503);}
}
