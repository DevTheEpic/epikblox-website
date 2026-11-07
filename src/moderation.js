import {presentationAssets} from './site-presentation.js';
import {communityRestriction} from './community-policy.js';
import {isBotPolicyBanned,botNameBan,botNamePattern} from './username-policy.js';
import {setNetworkBan} from './network-bans.js';
import {ObjectId} from 'mongodb';
import {ADMIN_AUDIT_ACTION} from './admin-audit.js';
import {renderAdminPage} from './admin-page.js';
import {signModerationRequest,verifyModerationRequest} from '../multiplayer-server/moderation-auth.js';
import {queueBanEmail,startAccountMailDelivery} from './account-notifications.js';

export const OWNER_PLAYER_ID=4;
export const COOWNER_PLAYER_ID=72;
export const PERMISSIONS=['ban','unban','kick','history','faces','creations'];
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const isCoOwner=user=>user?.playerId===COOWNER_PLAYER_ID&&user.username?.toLowerCase()==='kaynem12';
export const isOwner=user=>user?.playerId===OWNER_PLAYER_ID&&user.username?.toLowerCase()==='bustus'||isCoOwner(user);
export function accountBan(user,now=Date.now()) {
  if(isBotPolicyBanned(user))return botNameBan;
  const ban=user?.moderation?.ban;
  return ban&&(!ban.expiresAt||new Date(ban.expiresAt).getTime()>now)?ban:null;
}
export const activeBan=(user,now=Date.now())=>accountBan(user,now)||user?.networkBan||null;
export function permissionsFor(user) {
  if(!user||activeBan(user))return [];
  return isOwner(user)?[...PERMISSIONS]:PERMISSIONS.filter(p=>user.moderation?.permissions?.includes(p));
}
export const bannedResponse=user=>reply({code:'ACCOUNT_BANNED',banned:true,error:'This account is banned.',ban:publicBan(activeBan(user)),appealUrl:'/appeals'},403);
const publicBan=ban=>ban?{reason:ban.reason,note:ban.note,issuedAt:ban.issuedAt,expiresAt:ban.expiresAt}:null;
const publicUser=user=>({playerId:user.playerId,username:user.username,owner:isOwner(user),coOwner:isCoOwner(user),permissions:isOwner(user)?[...PERMISSIONS]:PERMISSIONS.filter(p=>user.moderation?.permissions?.includes(p)),ban:publicBan(activeBan(user))});
const activeBansFilter=(now=new Date())=>({$or:[
  {username:{$regex:botNamePattern},'moderation.botNameApproved':{$ne:true}},
  {'moderation.ban':{$ne:null},$or:[{'moderation.ban.expiresAt':null},{'moderation.ban.expiresAt':{$gt:now}}]}
]});
const headers={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"};
const document=(title,body,script='')=>'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+' - EpikBlox</title><link rel="stylesheet" href="/moderation.css">'+presentationAssets+'</head><body><main>'+body+'</main>'+script+'</body></html>';
export function banPage(user) {
  const ban=activeBan(user);
  if(!ban)return new Response(null,{status:303,headers:{Location:'/', 'Cache-Control':'no-store'}});
  const date=value=>new Date(value).toUTCString(),ipOnly=!accountBan(user),title=ipOnly?'IP Ban':'Account Banned';
  return new Response(document(title,'<h1>'+title+'</h1><p>Hello, <strong>'+escape(user.username)+'</strong>.</p><p>'+(ipOnly?'A network associated with your account is banned. You can request an IP ban review.':'Your EpikBlox account has been suspended.')+' You cannot play games while this ban is active.</p><dl><dt>Reviewed</dt><dd>'+escape(date(ban.issuedAt))+'</dd><dt>Reason</dt><dd>'+escape(ban.reason)+'</dd><dt>Moderator note</dt><dd class="note">'+escape(ban.note||'No additional note.')+'</dd><dt>Account access</dt><dd>'+escape(ban.expiresAt?'Available after '+date(ban.expiresAt):'Permanently banned')+'</dd></dl><p><a href="/appeals">Appeal this account or IP ban</a></p><form action="/logout" method="post"><button type="submit">Logout</button></form>'),{status:403,headers});
}
export function adminPage(user) {
  if(!permissionsFor(user).length)return new Response('Not found',{status:404,headers:{'Cache-Control':'no-store'}});
  return new Response(renderAdminPage(user,{manageSignups:isOwner(user)}),{headers});
}
async function readJSON(request,max=8192) {
  if(request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json')throw new Error('Expected JSON.');
  const reader=request.body?.getReader();if(!reader)throw new Error('Missing request.');
  let bytes=0,text='';const decoder=new TextDecoder();
  for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>max){await reader.cancel();throw new Error('Request too large.');}text+=decoder.decode(value,{stream:true});}
  return JSON.parse(text+decoder.decode());
}
export async function notifyModeration(env,id,action) {
  try {
    const url=new URL(env.MULTIPLAYER_URL);if(url.protocol!=='wss:')return false;
    url.protocol='https:';url.pathname='/internal/moderation';url.search='';url.hash='';
    const body=JSON.stringify({ids:[String(id)],banned:action==='ban'});
    const signed=await signModerationRequest(env.MULTIPLAYER_SECRET,body,'invalidate');
    const result=await fetch(url,{method:'POST',headers:signed,body,redirect:'manual',signal:AbortSignal.timeout(4000)});
    return result.ok;
  }catch{return false;}
}
export async function handleModerationStatus(request,env,useDatabase) {
  if(request.method!=='POST')return reply({error:'Not found'},404);
  let data,body;
  try {
    data=await readJSON(request);body=JSON.stringify(data);
    if(!await verifyModerationRequest(env.MULTIPLAYER_SECRET,body,request.headers,'status'))return reply({error:'Forbidden'},403);
  }catch{return reply({error:'Forbidden'},403);}
  if(!Array.isArray(data.ids)||data.ids.length>64||data.ids.some(id=>typeof id!=='string'||!ObjectId.isValid(id)))return reply({error:'Invalid accounts'},400);
  return useDatabase(env,async db=>{
    const rows=await db.collection('users').find({_id:{$in:data.ids.map(id=>new ObjectId(id))}},{projection:{username:1,playerId:1,networkKeys:1,policyAcceptance:1,discord:1,'moderation.ban':1,'moderation.botNameApproved':1,'moderation.authVersion':1}}).toArray();
    const found=new Map(rows.map(user=>[String(user._id),user]));
    // One indexed lookup for the entire batch instead of up to 64 serial queries.
    const keys=[...new Set(rows.filter(user=>!isOwner(user)).flatMap(user=>user.networkKeys||[]).filter(key=>/^[a-f0-9]{64}$/.test(key)))];
    const bans=keys.length?await db.collection('networkBans').find({key:{$in:keys},$or:[{expiresAt:null},{expiresAt:{$gt:new Date()}}]},{projection:{key:1}}).toArray():[];
    const blocked=new Set(bans.map(ban=>ban.key));
    return reply({accounts:data.ids.map(id=>{const user=found.get(id);const networkBan=user&&!isOwner(user)&&user.networkKeys?.some(key=>blocked.has(key));return {id,banned:!user||Boolean(activeBan(user)||networkBan||communityRestriction(user,env)),version:user?.moderation?.authVersion||0};})});
  });
}
export async function handleAdmin(request,env,getSignedInUser,useDatabase,notify=notifyModeration,context) {
  const user=await getSignedInUser(request,env),permissions=permissionsFor(user);
  if(!permissions.length)return reply({error:'Not found'},404);
  const url=new URL(request.url);
  if(request.method==='GET') {
    if(url.pathname==='/api/admin/me')return reply({username:user.username,owner:isOwner(user),coOwner:isCoOwner(user),permissions});
    return useDatabase(env,async db=>{
      if(url.pathname==='/api/admin/summary') {
        const now=new Date(),today=new Date(now);today.setUTCHours(0,0,0,0);
        const [totalUsers,activeBans,actionsToday]=await Promise.all([
          db.collection('users').countDocuments({}),
          db.collection('users').countDocuments(activeBansFilter(now)),
          permissions.includes('history')?db.collection('moderation_log').countDocuments({createdAt:{$gte:today},action:{$ne:ADMIN_AUDIT_ACTION}}):null
        ]);
        return reply({totalUsers,activeBans,actionsToday,asOf:now});
      }
      if(url.pathname==='/api/admin/bans'&&permissions.some(p=>['ban','unban','history'].includes(p))) {
        const now=new Date(),filter=activeBansFilter(now);
        const [users,total]=await Promise.all([
          db.collection('users').find(filter,{projection:{username:1,playerId:1,moderation:1}})
            .sort({'moderation.ban.issuedAt':-1}).limit(25).toArray(),
          db.collection('users').countDocuments(filter)
        ]);
        return reply({users:users.map(publicUser),total});
      }
      if(url.pathname==='/api/admin/users') {
        const q=(url.searchParams.get('q')||'').trim();
        if(!/^[A-Za-z0-9_]{1,20}$/.test(q))return reply({error:'Enter an exact username or player number.'},400);
        const filter=/^[1-9][0-9]{0,14}$/.test(q)?{playerId:Number(q)}:{usernameKey:q.toLowerCase()};
        const target=await db.collection('users').findOne(filter,{projection:{username:1,playerId:1,moderation:1}});
        return target?reply({user:publicUser(target)}):reply({error:'Account not found.'},404);
      }
      if(url.pathname==='/api/admin/staff'&&isOwner(user)) {
        const staff=await db.collection('users').find({$or:[{playerId:{$in:[OWNER_PLAYER_ID,COOWNER_PLAYER_ID]}},{'moderation.permissions':{$in:PERMISSIONS}}]},{projection:{username:1,playerId:1,moderation:1}}).sort({playerId:1}).limit(100).toArray();
        return reply({staff:staff.map(publicUser)});
      }
      if(url.pathname==='/api/admin/history'&&permissions.includes('history')) {
        const projection={actorName:1,targetName:1,action:1,reason:1,note:1,expiresAt:1,permissions:1,createdAt:1,_id:0};
        const [moderation,gameAdmin]=await Promise.all([
          db.collection('moderation_log').find({action:{$ne:ADMIN_AUDIT_ACTION}},{projection}).sort({createdAt:-1}).limit(50).toArray(),
          db.collection('moderation_log').find({action:ADMIN_AUDIT_ACTION},{projection}).sort({createdAt:-1}).limit(200).toArray()
        ]);
        const records=[...moderation,...gameAdmin].sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt));
        return reply({records});
      }
      return reply({error:'Not found'},404);
    });
  }
  if(request.method!=='POST')return reply({error:'Use GET or POST.'},405);
  if(url.pathname!=='/api/admin/action')return reply({error:'Not found'},404);
  if(request.headers.get('Origin')!==url.origin)return reply({error:'Invalid origin.'},403);
  let input;try{input=await readJSON(request);}catch{return reply({error:'Invalid or oversized request.'},400);}
  if(!input||!Number.isSafeInteger(input.playerId)||input.playerId<1||!['ban','unban','kick','permissions'].includes(input.action))return reply({error:'Invalid action.'},400);
  if(input.action==='ban'&&(typeof input.reason!=='string'||!input.reason.trim()||input.reason.length>160||typeof(input.note??'')!=='string'||(input.note||'').length>1000||![0,3600,86400,259200,604800,1209600,2592000].includes(input.duration)))return reply({error:'Choose a ban length and enter a reason (up to 160 characters).'},400);
  if(input.action==='permissions'&&(!Array.isArray(input.permissions)||input.permissions.length>PERMISSIONS.length||input.permissions.some(p=>!PERMISSIONS.includes(p))))return reply({error:'Invalid permissions.'},400);
  const result=await useDatabase(env,async db=>{
    const session=db.client.startSession();
    try{return await session.withTransaction(async()=>{
      const users=db.collection('users');
      const actor=await users.findOne({_id:user._id},{session});
      const allowed=permissionsFor(actor);
      if(!allowed.length||(input.action==='permissions'?!isOwner(actor):!allowed.includes(input.action)))return {status:403,error:'You do not have permission for this action.'};
      const target=await users.findOne({playerId:input.playerId},{session});
      if(!target)return {status:404,error:'Account not found.'};
      if(isOwner(target)||target.playerId===actor.playerId)return {status:403,error:'This account is protected.'};
      if(!isOwner(actor)&&target.moderation?.permissions?.length)return {status:403,error:'Only an owner can moderate administrators.'};
      if(input.action==='unban'&&isBotPolicyBanned(target))return {status:409,error:'This name matches the bot rule. Review an account appeal to approve an exception.'};
      const now=new Date(),change={},increment={'moderation.revision':1};
      if(input.action==='permissions')change['moderation.permissions']=[...new Set(input.permissions)];
      else {
        increment['moderation.authVersion']=1;
        if(input.action==='ban')change['moderation.ban']={reason:input.reason.trim(),note:(input.note||'').trim(),issuedAt:now,expiresAt:input.duration?new Date(now.getTime()+input.duration*1000):null,by:actor.playerId};
        if(input.action==='unban')change['moderation.ban']=null;
      }
      await users.updateOne({_id:actor._id},{$inc:{'moderation.revision':1}},{session});
      await users.updateOne({_id:target._id},{$set:change,$inc:increment},{session});
      if(input.action==='ban'||input.action==='unban')await setNetworkBan(db,target,change['moderation.ban'],{session});
      await db.collection('moderation_log').insertOne({actorId:actor._id,actorName:actor.username,targetId:target._id,targetName:target.username,action:input.action,reason:change['moderation.ban']?.reason,note:change['moderation.ban']?.note,expiresAt:change['moderation.ban']?.expiresAt,permissions:change['moderation.permissions'],createdAt:now},{session});
      const mailQueued=input.action==='ban'?await queueBanEmail(db,env,target,change['moderation.ban'],{session}):false;
      return {status:200,id:target._id,mailQueued};
    },{readConcern:{level:'snapshot'},writeConcern:{w:'majority'},maxCommitTimeMS:10000});}finally{await session.endSession();}
  });
  if(result.error)return reply({error:result.error},result.status);
  if(result.mailQueued)await startAccountMailDelivery(env,useDatabase,context);
  if(input.action!=='permissions')await notify(env,result.id,input.action);
  return reply({ok:true});
}
