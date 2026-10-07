import {botNamePattern as pattern,botNameBan,isBotPolicyBanned} from './username-policy.js';
import {setNetworkBan} from './network-bans.js';
import {isOwner,permissionsFor,activeBan} from './moderation.js';
import {signModerationRequest} from '../multiplayer-server/moderation-auth.js';
const botReason=/^\s*(?:bots?|bot accounts?|bot{1,3}ing|bottling)\s*[.!]?\s*$/i;
export const isBotCandidate=user=>Number.isSafeInteger(user?.playerId)&&(isBotPolicyBanned(user)||botReason.test(activeBan(user)?.reason||''))&&!isOwner(user)&&!user.moderation?.permissions?.length;
const reviewedIdentity=user=>Number.isSafeInteger(user?.playerId)&&user.playerId>0&&typeof user.username==='string'&&/^[A-Za-z0-9_]{3,20}$/.test(user.username);
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
export async function handleBotCleanup(request,env,user,useDatabase){
 if(!isOwner(user)||!permissionsFor(user).length)return reply({error:'Not found.'},404);
 if(request.method==='GET')return useDatabase(env,async db=>{const rows=await db.collection('users').find({$or:[{username:{$regex:pattern}},{'moderation.ban.reason':{$regex:botReason},$or:[{'moderation.ban.expiresAt':null},{'moderation.ban.expiresAt':{$gt:new Date()}}]}]},{projection:{username:1,playerId:1,moderation:1}}).sort({playerId:1}).limit(250).toArray();return reply({users:rows.filter(isBotCandidate).map(({playerId,username})=>({playerId,username}))});});
 if(request.method!=='POST')return reply({error:'Use GET or POST.'},405);
 if(request.headers.get('Origin')!==new URL(request.url).origin||request.headers.get('Sec-Fetch-Site')==='cross-site')return reply({error:'Forbidden.'},403);
 let input;try{if(request.headers.get('Content-Type')?.split(';')[0]!=='application/json')throw Error();const text=await request.text();if(text.length>24000)throw Error();input=JSON.parse(text);}catch{return reply({error:'Invalid request.'},400);}
 if(!Array.isArray(input?.users)||!input.users.length||input.users.length>250||input.users.some(u=>!reviewedIdentity(u))||new Set(input.users.map(u=>u.playerId)).size!==input.users.length)return reply({error:'Review the account list first.'},400);
 const result=await useDatabase(env,async db=>{const session=db.client.startSession();try{return await session.withTransaction(async()=>{
  const users=db.collection('users'),actor=await users.findOne({_id:user._id},{session});if(!isOwner(actor)||!permissionsFor(actor).length)return {error:'Owner access is required.',status:403};
  const ids=input.users.map(u=>u.playerId),found=await users.find({playerId:{$in:ids}},{session}).toArray(),names=new Map(input.users.map(u=>[u.playerId,u.username]));
  if(found.length!==ids.length||found.some(u=>!isBotCandidate(u)||names.get(u.playerId)!==u.username))return {error:'The account list changed. Scan and review again.',status:409};
  const now=new Date(),batch=crypto.randomUUID();
  for(const target of found){await setNetworkBan(db,target,botNameBan,{session});await db.collection('deletedAccounts').insertOne({_id:target._id,account:target,deletedAt:now,deletedBy:actor.playerId,batch},{session});}
  const objectIds=found.map(u=>u._id);await db.collection('sessions').deleteMany({userId:{$in:objectIds}},{session});
  const removed=await users.deleteMany({_id:{$in:objectIds}},{session});
  await users.updateOne({_id:actor._id},{$inc:{'moderation.revision':1}},{session});
  await db.collection('moderation_log').insertOne({actorId:actor._id,actorName:actor.username,targetName:removed.deletedCount+' reviewed bot accounts',action:'bot-cleanup',reason:'Owner-reviewed bot account cleanup',targets:input.users,batch,createdAt:now},{session});
  return {deleted:removed.deletedCount,ids:objectIds.map(String)};
 },{readConcern:{level:'snapshot'},writeConcern:{w:'majority'},maxCommitTimeMS:10000});}finally{await session.endSession();}});
 if(result.error)return reply({error:result.error},result.status);
 // Invalidate existing game connections in batches supported by the game server.
 try{const url=new URL(env.MULTIPLAYER_URL);if(url.protocol==='wss:'){url.protocol='https:';url.pathname='/internal/moderation';url.search='';url.hash='';for(let offset=0;offset<result.ids.length;offset+=64){const body=JSON.stringify({ids:result.ids.slice(offset,offset+64),banned:true}),headers=await signModerationRequest(env.MULTIPLAYER_SECRET,body,'invalidate');await fetch(url,{method:'POST',headers,body,redirect:'manual',signal:AbortSignal.timeout(4000)});}}}catch{}
 return reply({deleted:result.deleted});
}
