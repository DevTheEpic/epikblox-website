import {consumeLoginAttempt} from './login-throttle.js';
import {networkKey} from './network-bans.js';
import {consumeSecondFactor} from './totp.js';
import {brandedMessage} from './account-mail.js';
import {ensureDatabaseSetup} from './database-setup.js';

const encoder=new TextEncoder(),LIFETIME=15*60*1000,COOLDOWN=60000,HOUR=3600000;
const reply=(data,status=200,headers={})=>Response.json(data,{status,headers:{'Cache-Control':'no-store',...headers}});
const idOf=user=>String(user._id);

export function normalizeEmail(value){
  if(typeof value!=='string')return null;
  const email=value.trim().toLowerCase();
  if(email.length>254)return null;
  const parts=email.split('@');if(parts.length!==2)return null;
  const [local,domain]=parts;
  if(!local||local.length>64||!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local)||local.startsWith('.')||local.endsWith('.')||local.includes('..'))return null;
  if(!domain.includes('.')||!domain.split('.').every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))return null;
  return email;
}

export async function ensureEmailIndexes(db){
  await ensureDatabaseSetup(db,'email-indexes-v1',()=>Promise.all([
    db.collection('users').createIndex({emailKey:1},{unique:true,partialFilterExpression:{emailKey:{$type:'string'}},name:'unique_verified_email'}),
    db.collection('emailVerifications').createIndex({expiresAt:1},{expireAfterSeconds:0,name:'expire_email_verifications'}),
    db.collection('emailAttempts').createIndex({expiresAt:1},{expireAfterSeconds:0,name:'expire_email_attempts'})
  ]));
}

function verificationSecret(env){return env.EMAIL_VERIFICATION_SECRET||env.MULTIPLAYER_SECRET;}
export function emailDeliveryAvailable(env){
  return typeof verificationSecret(env)==='string'&&verificationSecret(env).length>=32&&!!normalizeEmail(env.EMAIL_FROM)&&
    (typeof env.EMAIL?.send==='function'||typeof env.RESEND_API_KEY==='string'&&env.RESEND_API_KEY.trim().length>0);
}
async function digest(value){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value)))].map(n=>n.toString(16).padStart(2,'0')).join('');}
async function codeDigest(env,challenge,code){
  const key=await crypto.subtle.importKey('raw',encoder.encode(verificationSecret(env)),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const data=JSON.stringify(['epikblox-email-v1',idOf(challenge),challenge.requestId,challenge.emailKey,code]);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(data)))].map(n=>n.toString(16).padStart(2,'0')).join('');
}
function equal(a,b){if(typeof a!=='string'||a.length!==b.length)return false;let different=0;for(let i=0;i<a.length;i++)different|=a.charCodeAt(i)^b.charCodeAt(i);return different===0;}
function randomCode(){
  // Rejection sampling avoids biased decimal codes.
  let value;do{value=crypto.getRandomValues(new Uint32Array(1))[0];}while(value>=4200000000);
  return String(value%100000000).padStart(8,'0');
}

export async function deliverVerificationEmail(env,email,code,requestId){
  return deliverAccountEmail(env,email,{subject:'Verify your EpikBlox email',...brandedMessage({title:'Verify your email',body:'Your EpikBlox verification code is '+code+'. Enter it on your Account page. It expires in 15 minutes.',code})},'verify/'+requestId);
}
class EmailDeliveryError extends Error {
  constructor(code){super('Email service did not accept the message.');this.code=code;}
}
const deliveryMessages={
  testing_sender:'Email delivery is limited to the site owner while EpikBlox uses a test sender. A verified email domain must be configured before other addresses can receive verification emails.',
  unverified_sender:'EpikBlox\'s email sender has not been verified. The site owner needs to verify the sender domain before verification emails can be sent.',
  credentials:'EpikBlox\'s email service credentials need updating. The site owner needs to update the RESEND_API_KEY secret.',
  quota:'The email service has reached its sending limit. Please try again later.',
  rate_limit:'The email service is busy. Please wait a minute and try again.'
};
function rejectedDelivery(status,result){
  const name=String(result?.name||''),message=String(result?.message||'').toLowerCase();
  let code='provider_rejected';
  if(status===401||name==='restricted_api_key'||name==='invalid_api_key'||message.includes('api key is invalid'))code='credentials';
  else if(status===403&&message.includes('testing emails'))code='testing_sender';
  else if(status===403&&message.includes('domain')&&message.includes('verified'))code='unverified_sender';
  else if(name==='daily_quota_exceeded'||name==='monthly_quota_exceeded')code='quota';
  else if(status===429)code='rate_limit';
  // Do not log provider messages: they may contain recipients or credentials.
  console.error('Account email delivery failed: '+code);
  return new EmailDeliveryError(code);
}
export async function deliverAccountEmail(env,email,content,requestId){
  const message={from:normalizeEmail(env.EMAIL_FROM),to:[email],...content};
  if(typeof env.EMAIL?.send==='function'){
    const result=await env.EMAIL.send(message);
    if(!result?.messageId)throw Error('Email service did not accept the message.');
    return;
  }
  const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY.trim(),'Content-Type':'application/json','Idempotency-Key':'epikblox-'+requestId},body:JSON.stringify(message),signal:AbortSignal.timeout(10000)});
  let result;try{result=await response.json();}catch{throw Error('Email service did not accept the message.');}
  if(!response.ok||typeof result?.id!=='string'||!result.id)throw rejectedDelivery(response.status,result);
}

export async function consumeEmailSend(db,request,env,user,email,now){
  const network=await networkKey(request,env),start=Math.floor(now/HOUR)*HOUR;
  const buckets=[['user:'+idOf(user),6],['email:'+await digest(email),10],...(network?[['network:'+network,30]]:[])];
  for(const [key,limit] of buckets){
    const _id=key+':'+start,collection=db.collection('emailAttempts');
    try{await collection.updateOne({_id},{$inc:{count:1},$setOnInsert:{expiresAt:new Date(start+2*HOUR)}},{upsert:true});}
    catch(error){if(error.code!==11000)throw error;await collection.updateOne({_id},{$inc:{count:1}});}
    if((await collection.findOne({_id}))?.count>limit)return Math.max(1,Math.ceil((start+HOUR-now)/1000));
  }
  return 0;
}
const limited=seconds=>reply({error:'Please wait before trying again.',retryAfter:seconds},429,{'Retry-After':String(seconds)});

export async function inputOf(request){
  const reader=request.body?.getReader();if(!reader)throw Error();let text='',size=0;const decoder=new TextDecoder();
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1024){await reader.cancel();throw Error();}text+=decoder.decode(value,{stream:true});}const input=JSON.parse(text+decoder.decode());if(!input||typeof input!=='object'||Array.isArray(input))throw Error();return input;}
  finally{reader.releaseLock();}
}
export async function handleAccountEmail(request,env,getUser,useDatabase,verifyPassword){
  const path=new URL(request.url).pathname;
  if(path==='/api/account/email'&&request.method!=='GET'||path!=='/api/account/email'&&request.method!=='POST')return reply({error:'Method not allowed.'},405,{Allow:path==='/api/account/email'?'GET':'POST'});
  if(request.method==='POST'&&request.headers.get('Origin')!==new URL(request.url).origin)return reply({error:'Forbidden.'},403);
  const user=await getUser(request,env);if(!user)return reply({error:'Log in to manage your email.'},401);
  if(request.method==='GET')return useDatabase(env,async db=>{
    const [account,pending]=await Promise.all([db.collection('users').findOne({_id:user._id},{projection:{email:1,emailVerifiedAt:1}}),db.collection('emailVerifications').findOne({_id:user._id,sent:true,expiresAt:{$gt:new Date()}})]);
    if(!account)return reply({error:'Account not found.'},401);
    return reply({email:account.email||null,verified:!!account.emailVerifiedAt,pendingEmail:pending?.email||null,deliveryAvailable:emailDeliveryAvailable(env)});
  });
  if(request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json')return reply({error:'Expected JSON.'},415);
  let input;try{input=await inputOf(request);}catch{return reply({error:'Invalid or oversized request.'},400);}
  return useDatabase(env,async db=>{
    await ensureEmailIndexes(db);
    const users=db.collection('users'),challenges=db.collection('emailVerifications'),now=Date.now();
    if(path==='/api/account/email/send'){
      const email=normalizeEmail(input.email),password=input.password;
      if(!email)return reply({error:'Enter a valid email address.'},400);
      if(typeof password!=='string'||!password||password.length>128)return reply({error:'Enter your current password.'},400);
      const account=await users.findOne({_id:user._id});if(!account)return reply({error:'Account not found.'},401);
      const attempt=await consumeLoginAttempt(db,request,env,account.usernameKey||account.username);
      if(!attempt.allowed)return limited(attempt.retryAfter);
      if(!await verifyPassword(password,account.password))return reply({error:'Your current password is incorrect.'},400);
      if(!await consumeSecondFactor(db,env,account,input.twoFactorCode))return reply({error:'Enter a fresh authenticator code or an unused recovery code.'},400);
      if(account.emailKey===email&&account.emailVerifiedAt)return reply({verified:true,email,pendingEmail:null});
      if(!emailDeliveryAvailable(env))return reply({error:'Email verification is temporarily unavailable. Please try again later.'},503);
      const other=await users.findOne({emailKey:email});if(other&&idOf(other)!==idOf(user))return reply({error:'This email cannot be linked. Try a different address.'},409);
      const previous=await challenges.findOne({_id:user._id});
      if(previous?.createdAt?.getTime()>now-COOLDOWN)return limited(Math.ceil((previous.createdAt.getTime()+COOLDOWN-now)/1000));
      const retryAfter=await consumeEmailSend(db,request,env,user,email,now);if(retryAfter)return limited(retryAfter);
      const code=randomCode(),challenge={_id:user._id,requestId:crypto.randomUUID(),email,emailKey:email,createdAt:new Date(now),expiresAt:new Date(now+LIFETIME),attempts:0,sent:false};
      challenge.codeHash=await codeDigest(env,challenge,code);
      const {_id,...pending}=challenge;
      try{await challenges.updateOne({_id,$or:[{createdAt:{$lte:new Date(now-COOLDOWN)}},{createdAt:{$exists:false}}]},{$set:pending},{upsert:true});}
      catch(error){if(error.code===11000)return limited(60);throw error;}
      try{await deliverVerificationEmail(env,email,code,challenge.requestId);}
      catch(error){
        await challenges.deleteOne({_id:user._id,requestId:challenge.requestId});
        return reply({error:error instanceof EmailDeliveryError&&deliveryMessages[error.code]||'Your verification email could not be sent. Please try again later.'},503);
      }
      const saved=await challenges.updateOne({_id:user._id,requestId:challenge.requestId},{$set:{sent:true}});
      if(!saved.matchedCount)return reply({error:'Request a new verification code.'},409);
      return reply({sent:true,pendingEmail:email,expiresIn:900,retryAfter:60});
    }
    if(path==='/api/account/email/verify'){
      if(typeof input.code!=='string'||!/^\d{8}$/.test(input.code))return reply({error:'Enter the 8-digit code from your email.'},400);
      const challenge=await challenges.findOne({_id:user._id,sent:true,expiresAt:{$gt:new Date(now)},attempts:{$lt:5}});
      const invalid=()=>reply({error:'That code is invalid or expired. Request a new code if needed.'},400);
      if(!challenge||typeof verificationSecret(env)!=='string'||verificationSecret(env).length<32)return invalid();
      const attempt=await challenges.updateOne({_id:user._id,requestId:challenge.requestId,sent:true,expiresAt:{$gt:new Date(now)},attempts:{$lt:5}},{$inc:{attempts:1}});
      if(!attempt.matchedCount||!equal(challenge.codeHash,await codeDigest(env,challenge,input.code)))return invalid();
      const session=db.client.startSession();let verified=false;
      try{
        await session.withTransaction(async()=>{
          verified=false;
          const current=await challenges.findOne({_id:user._id,requestId:challenge.requestId,sent:true,codeHash:challenge.codeHash,expiresAt:{$gt:new Date()},attempts:{$lte:5}},{session});
          if(!current)return;
          const saved=await users.updateOne({_id:user._id},{$set:{email:current.email,emailKey:current.emailKey,emailVerifiedAt:new Date(),updatedAt:new Date()}},{session});
          if(!saved.matchedCount)return;
          await challenges.deleteMany({_id:user._id,requestId:current.requestId},{session});
          verified=true;
        });
      }catch(error){if(error.code===11000)return reply({error:'This email cannot be linked. Try a different address.'},409);throw error;}
      finally{await session.endSession();}
      return verified?reply({verified:true,email:challenge.email,pendingEmail:null}):invalid();
    }
    return reply({error:'Not found.'},404);
  });
}
