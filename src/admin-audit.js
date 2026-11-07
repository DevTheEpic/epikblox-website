import {ObjectId} from 'mongodb';
import {isAdminName} from '../multiplayer-server/admin-access.js';
import {verifyModerationRequest} from '../multiplayer-server/moderation-auth.js';

export const ADMIN_AUDIT_ACTION='In-game admin';
const OPS=['fly','tp','bring','kill','fling','cooldown'];
const KEYS=['id','at','adminId','op','detail','gameId'];
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const accountId=value=>typeof value==='string'&&/^[a-f0-9]{24}$/.test(value);
const eventId=value=>typeof value==='string'&&/^[a-f0-9-]{36}$/.test(value);
const detailText=value=>typeof value==='string'&&/^[A-Za-z0-9_ .]{1,80}$/.test(value);
const gameText=value=>typeof value==='string'&&/^[A-Za-z0-9:_-]{0,60}$/.test(value);
const MAX_AGE=2*24*60*60*1000;

export function validAuditEvent(event,now=Date.now()){
 return Boolean(event)&&typeof event==='object'&&!Array.isArray(event)&&Object.keys(event).every(key=>KEYS.includes(key))&&
  eventId(event.id)&&accountId(event.adminId)&&OPS.includes(event.op)&&detailText(event.detail)&&gameText(event.gameId)&&
  Number.isSafeInteger(event.at)&&event.at<=now+300000&&event.at>=now-MAX_AGE;
}

export async function saveAuditEvents(database,events,now=new Date()){
 const ids=[...new Set(events.map(event=>event.adminId))];
 const users=await database.collection('users').find({_id:{$in:ids.map(id=>new ObjectId(id))}},{projection:{_id:1,username:1}}).toArray();
 const admins=new Map(users.filter(user=>isAdminName(user.username)).map(user=>[String(user._id),user]));
 const rows=events.filter(event=>admins.has(event.adminId));
 if(!rows.length)return 0;
 await database.collection('moderation_log').bulkWrite(rows.map(event=>{
  const admin=admins.get(event.adminId);
  return {updateOne:{filter:{eventId:event.id},update:{$setOnInsert:{eventId:event.id,actorId:admin._id,actorName:admin.username,targetName:event.gameId||'Unknown game',action:ADMIN_AUDIT_ACTION,reason:event.op+' '+event.detail,createdAt:new Date(Math.min(event.at,now.getTime()))}},upsert:true}};
 }),{ordered:false});
 return rows.length;
}

export async function handleAdminAuditEvents(request,env,useDatabase){
 if(request.method!=='POST')return reply({error:'Use POST.'},405);
 if(request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json')return reply({error:'Expected JSON.'},415);
 let body='',size=0;const reader=request.body?.getReader(),decoder=new TextDecoder();
 try{
  if(!reader)throw Error();
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>24576){await reader.cancel();throw Error();}body+=decoder.decode(value,{stream:true});}
  body+=decoder.decode();
 }catch{return reply({error:'Invalid request.'},400);}finally{reader?.releaseLock();}
 if(!await verifyModerationRequest(env.MULTIPLAYER_SECRET,body,request.headers,'admin-audit'))return reply({error:'Forbidden.'},403);
 let events;
 try{
  const data=JSON.parse(body);events=data.events;
  if(!Array.isArray(events)||!events.length||events.length>32||Object.keys(data).some(key=>key!=='events'))throw Error();
  if(!events.every(event=>validAuditEvent(event)))throw Error();
 }catch{return reply({error:'Invalid admin events.'},400);}
 try{return await useDatabase(env,async database=>reply({ok:true,recorded:await saveAuditEvents(database,events)}));}
 catch{return reply({error:'Could not save admin events.'},503);}
}
