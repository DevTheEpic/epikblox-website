import {isOwner,activeBan} from './moderation.js';
import {inputOf} from './account-email.js';
import {consumeLoginAttempt} from './login-throttle.js';
import {encryptSecret,consumeSecondFactor} from './totp.js';
import {DISCORD_RECOVERY_BOT,botConfigured109,validateDiscordBot109} from './discord-recovery109.js';
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
const publicConfig=(row,env)=>({configured:botConfigured109(row),bot:row?.bot||null,revision:row?.revision||0,
 applicationId:/^\d{17,22}$/.test(env.DISCORD_CLIENT_ID||'')?env.DISCORD_CLIENT_ID:null});
export async function handleDiscordRecoveryAdmin109(request,env,getUser,useDatabase,verifyPassword,send=fetch){
 const user=await getUser(request,env);if(!isOwner(user)||activeBan(user))return reply({error:'Not found.'},404);
 if(request.method==='GET')return useDatabase(env,async db=>reply(publicConfig(await db.collection('siteSettings').findOne({_id:DISCORD_RECOVERY_BOT}),env)));
 if(request.method!=='POST')return reply({error:'Use GET or POST.'},405);
 if(request.headers.get('Origin')!==new URL(request.url).origin)return reply({error:'Forbidden.'},403);
 if(request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json')return reply({error:'Expected JSON.'},415);
 let input;try{input=await inputOf(request);}catch{return reply({error:'Invalid or oversized request.'},400);}
 if(!['save','disable'].includes(input.action)||!Number.isSafeInteger(input.revision)||input.revision<0||typeof input.password!=='string'||!input.password||input.password.length>128)return reply({error:'Enter your current password and refresh the bot settings.'},400);
 const token=typeof input.token==='string'?input.token.trim():'';
 if(input.action==='save'&&!/^[A-Za-z0-9._-]{30,256}$/.test(token))return reply({error:'Enter a valid Discord bot token.'},400);
 return useDatabase(env,async db=>{
  const current=await db.collection('users').findOne({_id:user._id});
  if(!isOwner(current)||activeBan(current))return reply({error:'Not found.'},404);
  const attempt=await consumeLoginAttempt(db,request,env,'discord-bot-setup:'+current.username);
  if(!attempt.allowed)return reply({error:'Wait before trying again.'},429);
  if(!await verifyPassword(input.password,current.password))return reply({error:'Your current password is incorrect.'},400);
  let bot,secret;
  if(input.action==='save'){
   try{bot=await validateDiscordBot109(token,send);secret=await encryptSecret(env,DISCORD_RECOVERY_BOT,token);}
   catch{return reply({error:'The bot could not be verified. Check its token and try again.'},400);}
  }
  const settings=db.collection('siteSettings');
  try{await settings.updateOne({_id:DISCORD_RECOVERY_BOT},{$setOnInsert:{revision:0,enabled:false}},{upsert:true});}catch(error){if(error.code!==11000)throw error;}
  const session=db.client.startSession();
  try{
   return await session.withTransaction(async()=>{
    const fresh=await db.collection('users').findOne({_id:user._id},{session});
    if(!isOwner(fresh)||activeBan(fresh)||(fresh.credentialVersion||0)!==(current.credentialVersion||0))return reply({error:'Your account changed. Log in again.'},403);
    const latest=await settings.findOne({_id:DISCORD_RECOVERY_BOT},{session});
    if(latest?.revision!==input.revision)return reply({error:'The bot settings changed. Refresh and try again.'},409);
    if(!await consumeSecondFactor(db,env,fresh,input.code,{session}))return reply({error:'Enter a fresh authenticator or recovery code.'},400);
    await db.collection('users').updateOne({_id:user._id},{$inc:{'moderation.revision':1}},{session});
    const updated=await settings.findOneAndUpdate({_id:DISCORD_RECOVERY_BOT,revision:input.revision},
     {$set:{enabled:input.action==='save',secret:secret||null,bot:bot||null,retryAt:null,updatedAt:new Date()},$inc:{revision:1}},
     {session,returnDocument:'after'});
    if(!updated)return reply({error:'The bot settings changed. Refresh and try again.'},409);
    await db.collection('moderation_log').insertOne({actorId:user._id,actorName:fresh.username,targetName:'Discord password recovery',action:'discord-recovery',reason:input.action==='save'?'Recovery bot configured':'Recovery bot disabled',createdAt:new Date()},{session});
    return reply(publicConfig(updated,env));
   },{readConcern:{level:'snapshot'},writeConcern:{w:'majority'},maxCommitTimeMS:10000});
  }finally{await session.endSession();}
 });
}
