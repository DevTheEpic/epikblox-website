import {presentationAssets} from './site-presentation.js';
import {accountBan,permissionsFor,isOwner,notifyModeration} from './moderation.js';
import {networkKey,networkBanVersion,setNetworkBan} from './network-bans.js';
import {isBotPolicyBanned} from './username-policy.js';
import {ObjectId} from 'mongodb';

const COOKIE='__Host-epikblox_appeals',DAY=86400000,OPEN='open';
const transactionOptions={readConcern:{level:'snapshot'},writeConcern:{w:'majority'},maxCommitTimeMS:10000};
const sha=async text=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))].map(v=>v.toString(16).padStart(2,'0')).join('');
const reply=(data,status=200,cookie)=>Response.json(data,{status,headers:{'Cache-Control':'no-store',...(cookie?{'Set-Cookie':cookie}:{})}});
const fail=(error,status=400)=>({error,status});
const sameOrigin=request=>request.headers.get('Origin')===new URL(request.url).origin&&request.headers.get('Sec-Fetch-Site')!=='cross-site';
const activeNetwork=key=>({key,$or:[{expiresAt:null},{expiresAt:{$gt:new Date()}}]});
const ownBanVersion=ban=>ban?networkBanVersion(ban)+'|'+(ban.policy||'')+'|'+(ban.by||''):null;
const accountVersion=user=>ownBanVersion(accountBan(user))+'|'+ownBanVersion(user?.moderation?.ban);

async function readJSON(request){
 if(request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json')throw Error();
 const reader=request.body?.getReader();if(!reader)throw Error();
 let size=0,text='';const decoder=new TextDecoder();
 for(;;){const {value,done}=await reader.read();if(done)break;if((size+=value.length)>8192){await reader.cancel();throw Error();}text+=decoder.decode(value,{stream:true});}
 return JSON.parse(text+decoder.decode());
}
async function identity(request,user){
 const value=request.headers.get('Cookie')?.split(';').map(v=>v.trim()).find(v=>v.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
 const exists=/^[a-f0-9]{64}$/.test(value||'');
 if(user){const ownerKey='account:'+String(user._id);return {ownerKey,ownerKeys:[ownerKey,...(exists?['guest:'+await sha(value)]:[])]};}
 const token=exists?value:[...crypto.getRandomValues(new Uint8Array(32))].map(v=>v.toString(16).padStart(2,'0')).join('');
 const ownerKey='guest:'+await sha(token);
 return {ownerKey,ownerKeys:[ownerKey],cookie:exists?undefined:COOKIE+'='+token+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=2592000'};
}
async function context(db,user,key,options={}){
 const account=user?accountBan(user):null;
 let networks=key?await db.collection('networkBans').find(activeNetwork(key),options).toArray():[];
 // Signed-in players can also appeal a recorded network that currently blocks them.
 if(!networks.length&&user?.networkKeys?.length){
  const known=await db.collection('networkBans').findOne({key:{$in:user.networkKeys},$or:[{expiresAt:null},{expiresAt:{$gt:new Date()}}]},options);
  if(known){key=known.key;networks=await db.collection('networkBans').find(activeNetwork(key),options).toArray();}
 }
 return {account,networks,key};
}
const publicCase=row=>({id:row._id,kind:row.kind,status:row.status,username:row.username||null,playerId:row.playerId||null,message:row.message,createdAt:row.createdAt,reviewer:row.reviewerName||null,decision:row.decision||null,decidedAt:row.decidedAt||null,overdue:row.status===OPEN&&Date.now()-new Date(row.createdAt).getTime()>=2*DAY});
const publicBan=ban=>({reason:ban.reason,issuedAt:ban.issuedAt,expiresAt:ban.expiresAt||null});
async function indexes(db){
 await db.collection('appeals').createIndex({status:1,createdAt:1,_id:1},{name:'appeals_queue'});
 await db.collection('appeals').createIndex({ownerKey:1,createdAt:-1},{name:'appeals_owner'});
 await db.collection('appeals').createIndex({scopeKey:1,createdAt:-1},{name:'appeals_scope'});
 // Precreate the collection before the review transaction needs it.
 await db.collection('networkBanExceptions').createIndex({sourceId:1},{name:'network_exception_source'});
}

export function appealsPage(){
 const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ban appeals - EpikBlox</title><link rel="stylesheet" href="/moderation.css">${presentationAssets}</head><body class="appeals-page"><main>
 <h1>Ban appeals</h1><p>Think a ban was a mistake? Explain what happened so another moderator can review it.</p>
 <p id="appeal-identity">Loading your account and network status…</p><p id="appeal-status" role="status" aria-live="polite"></p>
 <form id="appeal-form" hidden><label for="appeal-kind">What are you appealing?</label><select id="appeal-kind" required></select>
 <p id="appeal-ban" class="note"></p><label for="appeal-message">Why should this ban be reviewed?</label><textarea id="appeal-message" minlength="10" maxlength="2000" rows="6" required placeholder="Explain why you think the ban was a mistake. Do not include passwords or your IP address."></textarea>
 <p>One appeal per ban. Your ban stays active while it is reviewed. IP appeals only remove the reviewed IP restriction; they do not restore a deleted account.</p><button id="appeal-submit">Submit appeal</button></form>
 <section><h2>Your appeals</h2><p id="appeal-empty">Loading…</p><ul id="appeal-cases"></ul></section>
 <p><a href="/login">Log in for an account appeal</a> · <a href="/home">Home</a></p><form action="/logout" method="post" id="appeal-logout" hidden><button>Log out</button></form>
 </main><script type="module" src="/appeals.js?v=1"></script></body></html>`;
 return new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"}});
}

export async function handleAppeals(request,env,getSignedInUser,useDatabase){
 if(!['GET','POST'].includes(request.method))return reply({error:'Use GET or POST.'},405);
 if(request.method==='POST'&&!sameOrigin(request))return reply({error:'Invalid origin.'},403);
 let input;
 if(request.method==='POST'){
  try{input=await readJSON(request);}catch{return reply({error:'Invalid or oversized request.'},400);}
  if(!input||!['account','ip'].includes(input.kind)||typeof input.message!=='string'||input.message.trim().length<10||input.message.length>2000||Object.keys(input).some(k=>!['kind','message'].includes(k)))return reply({error:'Choose an appeal type and explain what happened in 10–2000 characters.'},400);
 }
 const user=await getSignedInUser(request,env),key=await networkKey(request,env),who=await identity(request,user);
 const result=await useDatabase(env,async db=>{
  if(request.method==='GET'){
   const state=await context(db,user,key);
   const rows=await db.collection('appeals').find({ownerKey:{$in:who.ownerKeys}}).sort({createdAt:-1}).limit(50).toArray();
   return {signedIn:!!user,username:user?.username||null,account:state.account?publicBan(state.account):null,ip:state.networks.length?{active:true}:null,appeals:rows.map(publicCase)};
  }
  if(input.kind==='account'&&!user)return fail('Log in to the banned account to submit an account appeal.',401);
  await indexes(db);
  const session=db.client.startSession();
  try{return await session.withTransaction(async()=>{
   const options={session},current=user?await db.collection('users').findOne({_id:user._id},options):null;
   if(user&&!current)return fail('Your account session is no longer available. Please log in again.',401);
   const state=await context(db,current,key,options);
   if(input.kind==='account'&&!state.account||input.kind==='ip'&&!state.networks.length)return fail('There is no active ban of this type to appeal.',409);
   const scopeKey=input.kind==='account'?'account:'+String(current._id):'ip:'+state.key;
   const refs=state.networks.map(b=>({id:b._id,sourceId:b.sourceId,version:networkBanVersion(b),by:b.by||null})).sort((a,b)=>String(a.id).localeCompare(String(b.id)));
   if(input.kind==='ip')for(const ref of refs){
    if(!ObjectId.isValid(ref.sourceId))continue;
    const source=await db.collection('users').findOne({_id:new ObjectId(ref.sourceId)},options);
    ref.by ||= source?.moderation?.ban?.by||null;
    ref.staff=!!(source&&(isOwner(source)||source.moderation?.permissions?.length));
    if(!source&&!ref.by){const removed=await db.collection('deletedAccounts').findOne({_id:new ObjectId(ref.sourceId)},options);ref.by=removed?.deletedBy||null;}
   }
   const banVersion=input.kind==='account'?accountVersion(current):JSON.stringify(refs.map(({id,version})=>[id,version]));
   const id=await sha(scopeKey+'|'+banVersion),collection=db.collection('appeals'),existing=await collection.findOne({_id:id},options);
   if(existing)return who.ownerKeys.includes(existing.ownerKey)?{appeal:publicCase(existing),duplicate:true}:fail('An appeal for this IP ban has already been submitted. A moderator must review that case.',409);
   const recent=await collection.find({scopeKey,createdAt:{$gt:new Date(Date.now()-DAY)}},options).limit(3).toArray();
   if(recent.length>=3)return fail('Too many new appeals. Please try again tomorrow.',429);
   const row={_id:id,ownerKey:who.ownerKey,scopeKey,kind:input.kind,userId:current?._id||null,username:current?.username||null,playerId:current?.playerId||null,message:input.message.trim(),createdAt:new Date(),status:OPEN,banVersion,ban:input.kind==='account'?{...publicBan(state.account),by:state.account.by||current?.moderation?.ban?.by||null,policy:state.account.policy||null}:null,networkKey:input.kind==='ip'?state.key:null,networkRefs:input.kind==='ip'?refs:[],reviewerId:null};
   await collection.insertOne(row,options);
   return {appeal:publicCase(row)};
  },transactionOptions);}catch(error){if(error.code===11000)return fail('This ban already has an appeal. Refresh to see its status.',409);throw error;}finally{await session.endSession();}
 });
 return result.error?reply({error:result.error},result.status,who.cookie):reply(result,200,who.cookie);
}

export async function handleAdminAppeals(request,env,getSignedInUser,useDatabase,notify=notifyModeration){
 const user=await getSignedInUser(request,env);
 if(!permissionsFor(user).includes('unban'))return reply({error:'Appeal review requires permission to remove bans.'},403);
 const url=new URL(request.url);
 if(request.method==='GET'&&url.pathname==='/api/admin/appeals')return useDatabase(env,async db=>{
  const filter=url.searchParams.get('status')||'open',kind=url.searchParams.get('kind')||'all',after=url.searchParams.get('after');
  if(!['open','resolved'].includes(filter)||!['all','account','ip'].includes(kind)||after&&!/^[a-f0-9]{64}$/.test(after))return reply({error:'Invalid appeal filter.'},400);
  const query={status:filter==='open'?OPEN:{$in:['approved','denied']},...(kind==='all'?{}:{kind})};
  if(after){const cursor=await db.collection('appeals').findOne({_id:after});if(!cursor)return reply({error:'This page has expired. Refresh the appeal queue.'},400);query.$or=[{createdAt:{$gt:cursor.createdAt}},{createdAt:cursor.createdAt,_id:{$gt:cursor._id}}];}
  const [rows,openCount,overdueCount]=await Promise.all([
   db.collection('appeals').find(query).sort({createdAt:1,_id:1}).limit(26).toArray(),
   db.collection('appeals').countDocuments({status:OPEN}),
   db.collection('appeals').countDocuments({status:OPEN,createdAt:{$lte:new Date(Date.now()-2*DAY)}})
  ]);
  return reply({appeals:rows.slice(0,25).map(row=>({...publicCase(row),reviewerId:row.reviewerId,ban:row.ban?publicBan(row.ban):null,ownAssignment:row.reviewerId===user.playerId})),next:rows.length>25?rows[24]._id:null,openCount,overdueCount});
 });
 if(request.method!=='POST'||url.pathname!=='/api/admin/appeals/action')return reply({error:'Not found.'},404);
 if(!sameOrigin(request))return reply({error:'Invalid origin.'},403);
 let input;try{input=await readJSON(request);}catch{return reply({error:'Invalid or oversized request.'},400);}
 if(!input||!/^[a-f0-9]{64}$/.test(input.id)||!['claim','release','approve','deny'].includes(input.action)||Object.keys(input).some(k=>!['id','action','note'].includes(k)))return reply({error:'Invalid appeal action.'},400);
 if(['approve','deny'].includes(input.action)&&(typeof input.note!=='string'||input.note.trim().length<10||input.note.length>1000))return reply({error:'Write a decision explaining the outcome in 10–1000 characters.'},400);
 const result=await useDatabase(env,async db=>{
  await indexes(db);
  const session=db.client.startSession();
  try{return await session.withTransaction(async()=>{
   const options={session},users=db.collection('users'),collection=db.collection('appeals');
   const actor=await users.findOne({_id:user._id},options);
   if(!permissionsFor(actor).includes('unban'))return fail('Your appeal permissions changed.',403);
   const row=await collection.findOne({_id:input.id},options);
   if(!row)return fail('Appeal not found.',404);
   if(row.status!==OPEN)return fail('This appeal has already been resolved. Refresh the queue.',409);
   if(row.playerId===actor.playerId||row.ban?.by===actor.playerId||row.networkRefs.some(ref=>ref.by===actor.playerId))return fail('Another moderator must review this appeal. You cannot review your own ban or your own account.',403);
   const target=row.userId?await users.findOne({_id:row.userId},options):null;
   if(target&&(isOwner(target)||target.moderation?.permissions?.length)&&!isOwner(actor))return fail('An owner must review staff account appeals.',403);
   if(row.networkRefs.some(ref=>ref.staff)&&!isOwner(actor))return fail('An owner must review IP restrictions issued to staff.',403);
   if(row.reviewerId&&row.reviewerId!==actor.playerId&&!isOwner(actor))return fail('Another moderator is assigned to this appeal.',409);
   const now=new Date(),change={},ids=[];
   if(input.action==='claim'){change.reviewerId=actor.playerId;change.reviewerName=actor.username;change.claimedAt=now;}
   else if(input.action==='release'){change.reviewerId=null;change.reviewerName=null;change.claimedAt=null;}
   else{
    if(row.reviewerId!==actor.playerId)return fail('Assign this appeal to yourself before deciding it.',409);
    if(input.action==='approve'){
     if(row.kind==='account'){
      if(!target)return fail('This account was removed. It must be restored separately before an account appeal can be approved.',409);
      const ban=accountBan(target);
      if(ban&&accountVersion(target)!==row.banVersion)return fail('The account has a newer or changed ban. Do not remove it through this older appeal.',409);
      if(ban){
       await users.updateOne({_id:target._id},{$set:{'moderation.ban':null,...(isBotPolicyBanned(target)?{'moderation.botNameApproved':true}:{})},$inc:{'moderation.authVersion':1,'moderation.revision':1}},options);
       await setNetworkBan(db,target,null,options);ids.push(target._id);
      }
     }else{
      for(const ref of row.networkRefs){
       const ban=await db.collection('networkBans').findOne({_id:ref.id},options);
       if(ban&&networkBanVersion(ban)!==ref.version)return fail('This IP has a newer or changed ban. Refresh and review the newer case.',409);
      }
      for(const ref of row.networkRefs){
       await db.collection('networkBanExceptions').updateOne({_id:ref.id},{$set:{sourceId:ref.sourceId,banVersion:ref.version,appealId:row._id,approvedBy:actor.playerId,approvedAt:now}},{...options,upsert:true});
       await db.collection('networkBans').deleteMany({_id:ref.id},options);
      }
     }
    }
    change.status=input.action==='approve'?'approved':'denied';change.decision=input.note.trim();change.decidedAt=now;
   }
   await users.updateOne({_id:actor._id},{$inc:{'moderation.revision':1}},options);
   await collection.updateOne({_id:row._id,status:OPEN},{$set:change},options);
   await db.collection('moderation_log').insertOne({actorId:actor._id,actorName:actor.username,targetId:row.userId,targetName:row.username||'IP appeal',action:'appeal-'+input.action,appealId:row._id,reason:row.kind==='ip'?'IP ban appeal':'Account ban appeal',note:input.note?.trim()||null,createdAt:now},options);
   return {ok:true,ids};
  },transactionOptions);}finally{await session.endSession();}
 });
 if(result.error)return reply({error:result.error},result.status);
 for(const id of result.ids||[])await notify(env,id,'unban');
 return reply({ok:true});
}
