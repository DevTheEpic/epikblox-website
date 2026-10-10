import {inputOf} from './account-email.js';
import {activeBan,permissionsFor} from './moderation.js';
import {ensureDatabaseSetup} from './database-setup.js';
import {publicMemberFilter} from './players.js';
import {REPORT_REASONS} from '../epikblox-blank/public/report-reasons.js';

const reply=(data,status=200,headers={})=>Response.json(data,{status,headers:{'Cache-Control':'no-store',...headers}});
const validId=n=>Number.isSafeInteger(n)&&n>0;
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
export async function handlePlayerReports(request,env,getUser,useDatabase){
 const url=new URL(request.url),admin=url.pathname==='/api/admin/player-reports';
 if(!['GET','POST'].includes(request.method)||!admin&&request.method!=='POST')return reply({error:'Unsupported method.'},405);
 const user=await getUser(request,env);if(!user)return reply({error:'Log in to send a report.'},401);
 if(activeBan(user))return reply({error:'This account is restricted.'},403);
 const permissions=permissionsFor(user),canResolve=permissions.some(p=>['ban','kick'].includes(p));
 if(admin&&!permissions.some(p=>['ban','kick','history'].includes(p)))return reply({error:'Forbidden.'},403);
 let input;
 if(request.method==='POST'){
  if(request.headers.get('Origin')!==url.origin)return reply({error:'Forbidden.'},403);
  if(request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json')return reply({error:'Expected JSON.'},415);
  try{input=await inputOf(request);}catch{return reply({error:'Invalid or oversized request.'},400);}
  if(!input||typeof input!=='object')return reply({error:'Invalid report.'},400);
  if(admin){if(!canResolve)return reply({error:'Forbidden.'},403);if(typeof input.id!=='string'||!uuid.test(input.id)||input.action!=='resolve')return reply({error:'Invalid report action.'},400);}
  else if(!validId(input.playerId)||!REPORT_REASONS.includes(input.reason)||typeof input.note!=='string'||input.note.length>1000||typeof input.gameId!=='string'||input.gameId.length>100)return reply({error:'Choose a player, reason and a description of up to 1000 characters.'},400);
 }
 return useDatabase(env,async db=>{
  const reports=db.collection('playerReports');
  await ensureDatabaseSetup(db,'player-reports-v1',()=>Promise.all([reports.createIndex({status:1,createdAt:1,_id:1},{name:'open_reports_oldest_first'}),db.collection('reportAttempts').createIndex({expiresAt:1},{name:'expire_report_attempts',expireAfterSeconds:0})]));
  if(admin){
   if(request.method==='GET'){
    const filter={status:'open'},after=url.searchParams.get('after');
    if(after){const [date,id,...extra]=after.split('|'),time=new Date(date);if(extra.length||!uuid.test(id)||!Number.isFinite(time.getTime())||time.toISOString()!==date)return reply({error:'Invalid page.'},400);filter.$or=[{createdAt:{$gt:time}},{createdAt:time,_id:{$gt:id}}];}
    const found=await reports.find(filter).sort({createdAt:1,_id:1}).limit(51).toArray(),rows=found.slice(0,50),last=rows.at(-1);
    return reply({reports:rows.map(({_id,...row})=>({id:_id,...row})),next:found.length>50?new Date(last.createdAt).toISOString()+'|'+last._id:null,canResolve});
   }
   const result=await reports.updateOne({_id:input.id,status:'open'},{$set:{status:'resolved',reviewedAt:new Date(),reviewerId:user.playerId,reviewer:user.username}});
   return result.matchedCount?reply({ok:true}):reply({error:'This report was already reviewed or no longer exists.'},409);
  }
  if(!validId(user.playerId))return reply({error:'Your account could not load. Please sign in again.'},503);
  if(input.playerId===user.playerId)return reply({error:'You cannot report yourself.'},400);
  const target=await db.collection('users').findOne({...publicMemberFilter(),playerId:input.playerId},{projection:{playerId:1,username:1}});
  if(!target)return reply({error:'Player not found.'},404);
  const now=Date.now(),start=Math.floor(now/3600000)*3600000,attempts=db.collection('reportAttempts');
  for(const [key,limit] of [['sender:'+user.playerId,12],['pair:'+user.playerId+':'+input.playerId,3]]){
   const _id=key+':'+start;
   try{await attempts.updateOne({_id},{$inc:{count:1},$setOnInsert:{expiresAt:new Date(start+7200000)}},{upsert:true});}catch(error){if(error.code!==11000)throw error;await attempts.updateOne({_id},{$inc:{count:1}});}
   if((await attempts.findOne({_id})).count>limit)return reply({error:'You have sent several reports. Please wait before sending another.'},429,{'Retry-After':String(Math.ceil((start+3600000-now)/1000))});
  }
  await reports.insertOne({_id:crypto.randomUUID(),status:'open',reporterId:user.playerId,reporter:user.username,playerId:target.playerId,username:target.username,reason:input.reason,note:input.note.trim(),gameId:input.gameId,createdAt:new Date()});
  return reply({ok:true},201);
 });
}
