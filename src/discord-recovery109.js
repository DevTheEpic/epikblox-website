import {inputOf,consumeEmailSend,ensureEmailIndexes} from './account-email.js';
import {consumeLoginAttempt} from './login-throttle.js';
import {ensureDatabaseSetup} from './database-setup.js';
import {tokenHash,randomToken,decryptSecret} from './totp.js';
import {SITE_ORIGIN} from './account-mail.js';

export const DISCORD_RECOVERY_BOT='discord-recovery-bot-v1';
const reply=(data,status=200,headers={})=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store',...headers}});
const limited=seconds=>reply({error:'Please wait before trying again.',retryAfter:seconds},429,{'Retry-After':String(seconds)});
const invalid=()=>reply({error:'Find your account again before requesting a link.'},400);
const unavailable=()=>reply({error:'Discord recovery is not available right now. Use email recovery or contact staff.'},503);
const snowflake=value=>typeof value==='string'&&/^\d{17,22}$/.test(value);
const validToken=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{43}$/.test(value);
export const maskDiscordUsername=value=>{const chars=Array.from(String(value||''));return chars.slice(0,4).join('')+'*'.repeat(Math.max(0,chars.length-4));};
export const botConfigured109=row=>row?.enabled===true&&typeof row.secret?.cipher==='string';
export const versionClause109=(field,value)=>value===0?{$or:[{[field]:0},{[field]:{$exists:false}}]}:{[field]:value};
export function discordResetUserFilter109(reset){
 return {_id:reset.userId,'discord.id':reset.discordId,$and:[
  versionClause109('discordRevision',reset.discordRevision),versionClause109('credentialVersion',reset.credentialVersion)]};
}
export class DiscordDeliveryError109 extends Error{
 constructor(code,retryAfter=0){super('Discord could not deliver the recovery message.');this.code=code;this.retryAfter=retryAfter;}
}
export async function discordAPI109(token,path,body,send=fetch){
 let response,data;
 try{
  response=await send('https://discord.com/api/v10'+path,{method:body?'POST':'GET',redirect:'manual',
   headers:{Authorization:'Bot '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(8000)});
  data=await response.json().catch(()=>null);
 }catch{throw new DiscordDeliveryError109('unavailable');}
 if(response.status===429)throw new DiscordDeliveryError109('rate_limit',Math.max(1,Math.min(86400,Math.ceil(Number(data?.retry_after)||60))));
 if(response.status===401)throw new DiscordDeliveryError109('credentials');
 if(response.status===403)throw new DiscordDeliveryError109('dm_blocked');
 if(!response.ok||!data)throw new DiscordDeliveryError109('unavailable');
 return data;
}
export async function validateDiscordBot109(token,send=fetch){
 const bot=await discordAPI109(token,'/users/@me',undefined,send);
 if(bot.bot!==true||!snowflake(bot.id)||typeof bot.username!=='string')throw new DiscordDeliveryError109('credentials');
 return {id:bot.id,username:bot.username.slice(0,80)};
}
export async function deliverDiscordReset109(token,user,resetToken,send=fetch){
 const channel=await discordAPI109(token,'/users/@me/channels',{recipient_id:user.discord.id},send);
 if(!snowflake(channel.id)||channel.type!==1)throw new DiscordDeliveryError109('unavailable');
 const message=await discordAPI109(token,'/channels/'+channel.id+'/messages',{
  content:'A password reset was requested for your EpikBlox account, '+user.username+'.\n\nChoose a new password: <'+SITE_ORIGIN+'/new/forgot/#token='+resetToken+'>\n\nThis link expires in 15 minutes and can be used once. Your authenticator stays enabled. If you did not request this, ignore this message. Never share this link.',
  allowed_mentions:{parse:[]},flags:4,nonce:(await tokenHash(resetToken)).slice(0,25),enforce_nonce:true
 },send);
 if(!snowflake(message.id)||message.channel_id!==channel.id)throw new DiscordDeliveryError109('unavailable');
}
async function indexes(db){
 await ensureDatabaseSetup(db,'discord-recovery-indexes109',()=>Promise.all(['discordRecoveryLookups','discordRecoveryCooldowns','passwordResets','loginAttempts'].map(name=>db.collection(name).createIndex({expiresAt:1},{expireAfterSeconds:0,name:name==='loginAttempts'?'expire_login_attempts':'expire_'+name}))));
}
export async function handleDiscordRecovery109(request,env,useDatabase,send=fetch){
 const path=new URL(request.url).pathname;
 if(path==='/api/password-reset/discord/status'){
  if(request.method!=='GET')return reply({error:'Use GET.'},405);
  return useDatabase(env,async db=>reply({available:botConfigured109(await db.collection('siteSettings').findOne({_id:DISCORD_RECOVERY_BOT}))}));
 }
 if(!['/api/password-reset/discord/lookup','/api/password-reset/discord/request'].includes(path))return reply({error:'Not found.'},404);
 if(request.method!=='POST')return reply({error:'Use POST.'},405);
 if(request.headers.get('Origin')!==new URL(request.url).origin)return reply({error:'Forbidden.'},403);
 if(request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json')return reply({error:'Expected JSON.'},415);
 let input;try{input=await inputOf(request);}catch{return reply({error:'Invalid or oversized request.'},400);}
 const lookup=path.endsWith('/lookup'),username=typeof input.username==='string'?input.username.trim():'';
 if(lookup&&!/^[A-Za-z0-9_]{3,20}$/.test(username))return reply({error:'Enter your EpikBlox username.'},400);
 if(!lookup&&!validToken(input.ticket))return invalid();
 return useDatabase(env,async db=>{
  await indexes(db);
  const config=await db.collection('siteSettings').findOne({_id:DISCORD_RECOVERY_BOT});
  if(!botConfigured109(config))return unavailable();
  if(config.retryAt?.getTime()>Date.now())return limited(Math.ceil((config.retryAt.getTime()-Date.now())/1000));
  const attempts=await consumeLoginAttempt(db,request,env,'discord-recovery:'+(lookup?username:await tokenHash(input.ticket)));
  if(!attempts.allowed)return limited(attempts.retryAfter);
  const lookups=db.collection('discordRecoveryLookups'),now=Date.now();
  if(lookup){
   const user=await db.collection('users').findOne({usernameKey:username.toLowerCase()},{projection:{discord:1,discordRevision:1,credentialVersion:1}});
   if(!snowflake(user?.discord?.id)||typeof user?.discord?.username!=='string')return reply({error:'Discord recovery is unavailable for these details. Try your verified email or contact staff.'},400);
   const ticket=randomToken();
   await lookups.insertOne({_id:await tokenHash(ticket),userId:user._id,discordId:user.discord.id,
    discordRevision:user.discordRevision||0,credentialVersion:user.credentialVersion||0,used:false,expiresAt:new Date(now+300000)});
   return reply({ticket,maskedUsername:maskDiscordUsername(user.discord.username),expiresIn:300});
  }
  const hash=await tokenHash(input.ticket),selection=await lookups.findOne({_id:hash,used:false,expiresAt:{$gt:new Date(now)}});
  if(!selection)return invalid();
  const user=await db.collection('users').findOne(discordResetUserFilter109(selection),{projection:{username:1,discord:1}});
  if(!user)return invalid();
  await ensureEmailIndexes(db);
  const retry=await consumeEmailSend(db,request,env,user,'discord-recovery:'+selection.discordId,now);
  if(retry)return limited(retry);
  try{await db.collection('discordRecoveryCooldowns').updateOne({_id:String(user._id),$or:[{lastSentAt:{$lte:new Date(now-60000)}},{lastSentAt:{$exists:false}}]},{$set:{lastSentAt:new Date(now),expiresAt:new Date(now+3600000)}},{upsert:true});}
  catch(error){if(error.code===11000)return limited(60);throw error;}
  const claimed=await lookups.updateOne({_id:hash,used:false,expiresAt:{$gt:new Date()}},{$set:{used:true}});
  if(!claimed.matchedCount)return invalid();
  let token;
  try{token=await decryptSecret(env,DISCORD_RECOVERY_BOT,config.secret);}catch{return unavailable();}
  const resetToken=randomToken(),resetHash=await tokenHash(resetToken),resets=db.collection('passwordResets');
  await resets.insertOne({_id:resetHash,userId:user._id,method:'discord',discordId:selection.discordId,
   discordRevision:selection.discordRevision,credentialVersion:selection.credentialVersion,
   createdAt:new Date(now),expiresAt:new Date(now+900000),sent:false});
  try{
   await deliverDiscordReset109(token,user,resetToken,send);
   const saved=await resets.updateOne({_id:resetHash,sent:false,expiresAt:{$gt:new Date()}},{$set:{sent:true}});
   if(!saved.matchedCount)return invalid();
  }catch(error){
   await resets.deleteOne({_id:resetHash});
   if(error.code==='rate_limit'){
    await db.collection('siteSettings').updateOne({_id:DISCORD_RECOVERY_BOT,revision:config.revision},{$set:{retryAt:new Date(Date.now()+error.retryAfter*1000)}});
    return limited(error.retryAfter);
   }
   if(error.code==='dm_blocked')return reply({error:'Discord could not deliver the DM. Allow messages from the EpikBlox bot, then find your account and try again. You can also use email recovery.'},502);
   return reply({error:'The Discord reset message could not be sent. Try email recovery or contact staff.'},503);
  }
  return reply({sent:true,message:'A password reset link was sent to your linked Discord account. It expires in 15 minutes.',retryAfter:60});
 });
}
