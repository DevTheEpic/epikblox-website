import {activeBan,isOwner} from './moderation.js';
import {ensureRegistrationPolicy,registrationPolicy,REGISTRATION_ID} from './registration-policy.js';
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
export async function handleRegistrationAdmin(request,env,getUser,useDatabase){
 const user=await getUser(request,env);
 if(!isOwner(user)||activeBan(user))return reply({error:'Not found.'},404);
 if(request.method==='GET')return useDatabase(env,async db=>reply(await registrationPolicy(db)));
 if(request.method!=='POST')return reply({error:'Use GET or POST.'},405);
 if(request.headers.get('Origin')!==new URL(request.url).origin)return reply({error:'Invalid origin.'},403);
 if(request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json')return reply({error:'Expected JSON.'},415);
 let input;
 try{
  const reader=request.body?.getReader();if(!reader)throw Error();
  const decoder=new TextDecoder();let text='',bytes=0;
  for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;
   if(bytes>1024){await reader.cancel();throw Error();}text+=decoder.decode(value,{stream:true});}
  input=JSON.parse(text+decoder.decode());
 }catch{return reply({error:'Invalid or oversized request.'},400);}
 if(!input||typeof input.enabled!=='boolean'||!Number.isSafeInteger(input.revision)||input.revision<0)
  return reply({error:'A signup setting and its current revision are required.'},400);
 return useDatabase(env,async db=>{
  await ensureRegistrationPolicy(db);
  const session=db.client.startSession();
  try{
   const result=await session.withTransaction(async()=>{
    const actor=await db.collection('users').findOne({_id:user._id},{session});
    if(!isOwner(actor)||activeBan(actor))return {status:403,body:{error:'Only an owner can change signups.'}};
    // Recheck and lock current authority, following existing moderation actions.
    await db.collection('users').updateOne({_id:actor._id},{$inc:{'moderation.revision':1}},{session});
    const now=new Date();
    const setting=await db.collection('siteSettings').findOneAndUpdate(
     {_id:REGISTRATION_ID,revision:input.revision},
     {$set:{enabled:input.enabled,updatedAt:now,updatedBy:actor.username},$inc:{revision:1}},
     {session,returnDocument:'after'});
    if(!setting)return {status:409,body:{error:'Signups changed in another window. Refresh the status and try again.'}};
    await db.collection('moderation_log').insertOne({actorId:actor._id,actorName:actor.username,
     targetName:'Account registration',action:'signups',reason:input.enabled?'Signups enabled':'Signups disabled',createdAt:now},{session});
    return {status:200,body:{enabled:setting.enabled,revision:setting.revision,updatedAt:now,updatedBy:actor.username}};
   },{readConcern:{level:'snapshot'},writeConcern:{w:'majority'},maxCommitTimeMS:10000});
   return reply(result.body,result.status);
  }finally{await session.endSession();}
 });
}
