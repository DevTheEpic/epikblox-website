import {normalizeEmail,emailDeliveryAvailable,ensureEmailIndexes,consumeEmailSend,deliverAccountEmail,inputOf} from './account-email.js';
import {brandedMessage,SITE_ORIGIN} from './account-mail.js';
import {ensureDatabaseSetup} from './database-setup.js';
import {consumeLoginAttempt} from './login-throttle.js';
import {newAuthenticatorSecret,encryptSecret,decryptSecret,matchingCounter,consumeSecondFactor,tokenHash,randomToken,securitySecret} from './totp.js';

const reply=(data,status=200,headers={})=>Response.json(data,{status,headers:{'Cache-Control':'no-store',...headers}});
const limited=seconds=>reply({error:'Please wait before trying again.',retryAfter:seconds},429,{'Retry-After':String(seconds)});
async function otherSessions(db,request,user,session){
  const cookie=request.headers.get('Cookie')?.match(/(?:^|;\s*)__Host-epikblox_session=([A-Za-z0-9_-]{43})(?:;|$)/)?.[1];
  await db.collection('sessions').deleteMany({userId:user._id,...(cookie?{tokenHash:{$ne:await tokenHash(cookie)}}:{})},{session});
  if(cookie){
    const current=await db.collection('users').findOne({_id:user._id},{session,projection:{credentialVersion:1}});
    await db.collection('sessions').updateOne({userId:user._id,tokenHash:await tokenHash(cookie)},{$set:{credentialVersion:current?.credentialVersion||0}},{session});
  }
}
async function indexes(db){
  await ensureDatabaseSetup(db,'security-indexes-v1',()=>Promise.all(['twoFactorSetups','passwordResets'].map(name=>db.collection(name).createIndex({expiresAt:1},{expireAfterSeconds:0,name:'expire_'+name}))));
}
export async function handleAccountSecurity(request,env,getUser,useDatabase,verifyPassword){
  const path=new URL(request.url).pathname;
  if(path==='/api/account/security'&&request.method!=='GET'||path!=='/api/account/security'&&request.method!=='POST')return reply({error:'Method not allowed.'},405);
  if(request.method==='POST'&&request.headers.get('Origin')!==new URL(request.url).origin)return reply({error:'Forbidden.'},403);
  const user=await getUser(request,env);if(!user)return reply({error:'Log in first.'},401);
  if(request.method==='GET')return useDatabase(env,async db=>{
    const current=await db.collection('users').findOne({_id:user._id},{projection:{twoFactor:1,emailVerifiedAt:1,'data.isAlphaUser':1}});
    if(!current)return reply({error:'Account not found.'},401);
    return reply({twoFactorEnabled:current.twoFactor?.enabled===true,recoveryCodesRemaining:current.twoFactor?.enabled?current.twoFactor.recoveryHashes?.length||0:0,badges:[...(current.data?.isAlphaUser?[{id:'alpha-tester',name:'Alpha Tester',image:'/assets/badges/classic/veteran.png',description:'Helped test EpikBlox during alpha.'}]:[]),...(current.emailVerifiedAt?[{id:'email-verified',name:'Email Verified',image:'/assets/badges/classic/inviter.png',description:'Verified an email address for this account.'}]:[])]});
  });
  if(request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json')return reply({error:'Expected JSON.'},415);
  let input;try{input=await inputOf(request);}catch{return reply({error:'Invalid or oversized request.'},400);}
  if(typeof input.password!=='string'||!input.password||input.password.length>128)return reply({error:'Enter your current password.'},400);
  return useDatabase(env,async db=>{
    await indexes(db);const users=db.collection('users'),setups=db.collection('twoFactorSetups'),current=await users.findOne({_id:user._id});
    if(!current)return reply({error:'Account not found.'},401);
    const attempt=await consumeLoginAttempt(db,request,env,current.usernameKey||current.username);if(!attempt.allowed)return limited(attempt.retryAfter);
    if(!await verifyPassword(input.password,current.password))return reply({error:'Your current password is incorrect.'},400);
    if(typeof securitySecret(env)!=='string'||securitySecret(env).length<32)return reply({error:'Account security is temporarily unavailable.'},503);
    if(path==='/api/account/security/setup'){
      if(current.twoFactor?.enabled)return reply({error:'Two-factor authentication is already enabled.'},409);
      if(!current.emailVerifiedAt)return reply({error:'Verify your email before enabling two-factor authentication.'},400);
      const secret=newAuthenticatorSecret(),requestId=crypto.randomUUID();
      await setups.updateOne({_id:user._id},{$set:{requestId,secret:await encryptSecret(env,user._id,secret),expiresAt:new Date(Date.now()+600000)}},{upsert:true});
      return reply({secret,uri:'otpauth://totp/'+encodeURIComponent('EpikBlox:'+current.username)+'?secret='+secret+'&issuer=EpikBlox&algorithm=SHA1&digits=6&period=30'});
    }
    if(path==='/api/account/security/enable'){
      const setup=await setups.findOne({_id:user._id,expiresAt:{$gt:new Date()}});if(!setup)return reply({error:'Start authenticator setup again.'},400);
      const secret=await decryptSecret(env,user._id,setup.secret),counter=await matchingCounter(secret,input.code);if(counter===null)return reply({error:'Enter the 6-digit code from your authenticator.'},400);
      const recoveryCodes=Array.from({length:8},()=>[...crypto.getRandomValues(new Uint8Array(16))].map(n=>n.toString(16).padStart(2,'0')).join(''));
      const factor={enabled:true,secret:setup.secret,lastCounter:counter,version:crypto.randomUUID(),recoveryHashes:await Promise.all(recoveryCodes.map(tokenHash))};
      const session=db.client.startSession();let saved=false;
      try{await session.withTransaction(async()=>{
        saved=false;
        if(!await setups.findOne({_id:user._id,requestId:setup.requestId,expiresAt:{$gt:new Date()}},{session}))return;
        const result=await users.updateOne({_id:user._id,'twoFactor.enabled':{$ne:true}},{$set:{twoFactor:factor,updatedAt:new Date()},$inc:{credentialVersion:1}},{session});if(!result.matchedCount)return;
        await setups.deleteMany({_id:user._id,requestId:setup.requestId},{session});await otherSessions(db,request,user,session);saved=true;
      });}finally{await session.endSession();}
      return saved?reply({enabled:true,recoveryCodes}):reply({error:'Start authenticator setup again.'},409);
    }
    if(path==='/api/account/security/disable'){
      if(!current.twoFactor?.enabled)return reply({enabled:false});
      const session=db.client.startSession();let saved=false;
      try{await session.withTransaction(async()=>{
        saved=false;const fresh=await users.findOne({_id:user._id},{session});if(!fresh?.twoFactor?.enabled)return;
        if(!await consumeSecondFactor(db,env,fresh,input.code,{session}))return;
        await users.updateOne({_id:user._id},{$set:{twoFactor:{enabled:false,version:crypto.randomUUID()},updatedAt:new Date()},$inc:{credentialVersion:1}},{session});
        await setups.deleteMany({_id:user._id},{session});await otherSessions(db,request,user,session);saved=true;
      });}finally{await session.endSession();}
      return saved?reply({enabled:false}):reply({error:'Enter a fresh authenticator code or an unused recovery code.'},400);
    }
    return reply({error:'Not found.'},404);
  });
}

export async function handlePasswordReset(request,env,useDatabase,createPasswordRecord){
  if(request.method!=='POST')return reply({error:'Use POST.'},405,{Allow:'POST'});
  if(request.headers.get('Origin')!==new URL(request.url).origin)return reply({error:'Forbidden.'},403);
  if(request.headers.get('Content-Type')?.split(';')[0].trim()!=='application/json')return reply({error:'Expected JSON.'},415);
  let input;try{input=await inputOf(request);}catch{return reply({error:'Invalid or oversized request.'},400);}
  const path=new URL(request.url).pathname;
  if(path==='/api/password-reset/request'){
    const email=normalizeEmail(input.email);if(!email)return reply({error:'Enter a valid email address.'},400);
    if(!emailDeliveryAvailable(env))return reply({error:'Password reset email is temporarily unavailable. Please try again later.'},503);
    return useDatabase(env,async db=>{
      await indexes(db);await ensureEmailIndexes(db);
      const user=await db.collection('users').findOne({emailKey:email,emailVerifiedAt:{$gt:new Date(0)}}),now=Date.now();
      const retry=await consumeEmailSend(db,request,env,user||{_id:'reset:'+await tokenHash(email)},email,now);if(retry)return limited(retry);
      const generic=()=>reply({requested:true,message:'If this email is verified on an account, a password reset link will arrive shortly. Check your inbox and spam folder.'});
      if(!user)return generic();
      const resets=db.collection('passwordResets');
      const previous=await resets.findOne({userId:user._id,createdAt:{$gt:new Date(now-60000)}});if(previous)return generic();
      const token=randomToken(),hash=await tokenHash(token),link=SITE_ORIGIN+'/forgot#token='+token;
      await resets.insertOne({_id:hash,userId:user._id,emailKey:email,createdAt:new Date(now),expiresAt:new Date(now+3600000),sent:false});
      try{
        await deliverAccountEmail(env,email,{subject:'Reset your EpikBlox password',...brandedMessage({title:'Reset your password',body:'Someone requested a password reset for your EpikBlox account. Use the button below to choose a new password. This link expires in 1 hour. Your authenticator stays enabled.',link,button:'Reset password'})},'reset/'+hash);
        await resets.updateOne({_id:hash},{$set:{sent:true}});
      }catch{await resets.deleteOne({_id:hash});}
      return generic();
    });
  }
  if(path==='/api/password-reset/complete'){
    if(typeof input.token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(input.token)||typeof input.password!=='string'||input.password.length<8||input.password.length>128)return reply({error:'Use a valid reset link and a password between 8 and 128 characters.'},400);
    return useDatabase(env,async db=>{
      const hash=await tokenHash(input.token),attempt=await consumeLoginAttempt(db,request,env,'password-reset:'+hash);if(!attempt.allowed)return limited(attempt.retryAfter);
      const reset=await db.collection('passwordResets').findOne({_id:hash,sent:true,expiresAt:{$gt:new Date()}});if(!reset)return reply({error:'This password reset link is invalid or expired.'},400);
      const password=await createPasswordRecord(input.password),session=db.client.startSession();let saved=false;
      try{await session.withTransaction(async()=>{
        saved=false;const current=await db.collection('passwordResets').findOne({_id:hash,sent:true,expiresAt:{$gt:new Date()}},{session});if(!current)return;
        const result=await db.collection('users').updateOne({_id:current.userId,emailKey:current.emailKey,emailVerifiedAt:{$gt:new Date(0)}},{$set:{password,updatedAt:new Date()},$inc:{credentialVersion:1}},{session});if(!result.matchedCount)return;
        await db.collection('sessions').deleteMany({userId:current.userId},{session});
        await db.collection('passwordResets').deleteMany({userId:current.userId},{session});
        await db.collection('emailVerifications').deleteMany({_id:current.userId},{session});
        await db.collection('twoFactorSetups').deleteMany({_id:current.userId},{session});saved=true;
      });}finally{await session.endSession();}
      return saved?reply({reset:true}):reply({error:'This password reset link is invalid or expired.'},400);
    });
  }
  return reply({error:'Not found.'},404);
}
