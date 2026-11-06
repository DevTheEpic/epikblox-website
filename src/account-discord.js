import {acceptedPolicy,communityStatus,discordConfigured,DISCORD_CALLBACK} from './community-policy.js';
import {activeBan,notifyModeration} from './moderation.js';
import {ensureDatabaseSetup} from './database-setup.js';
import {inputOf} from './account-email.js';
import {consumeLoginAttempt} from './login-throttle.js';
import {randomToken,tokenHash,consumeSecondFactor} from './totp.js';

const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const redirect=result=>new Response(null,{status:303,headers:{Location:'/account?discord='+result+'#discord-settings','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
const sessionToken=request=>request.headers.get('Cookie')?.match(/(?:^|;\s*)__Host-epikblox_session=([A-Za-z0-9_-]{43})(?:;|$)/)?.[1];
const validToken=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{43}$/.test(value);
// Workers does not implement redirect:'error'. Manual mode keeps secrets on
// the exact Discord endpoint; the caller rejects non-2xx responses.
const requestDiscord=(url,options)=>fetch(url,{...options,redirect:'manual',signal:AbortSignal.timeout(10000)});
async function indexes(db){
  await ensureDatabaseSetup(db,'discord-indexes-v1',()=>Promise.all([
    db.collection('discordLinkStates').createIndex({expiresAt:1},{expireAfterSeconds:0,name:'expire_discord_link_states'}),
    db.collection('discordLinkStates').createIndex({userId:1},{name:'discord_link_user'}),
    db.collection('discordIdentities').createIndex({userId:1},{name:'discord_identity_owner'}),
    db.collection('users').createIndex({'discord.id':1},{unique:true,partialFilterExpression:{'discord.id':{$type:'string'}},name:'unique_discord_link'})
  ]));
}
async function callback(request,env,getUser,useDatabase){
  if(request.method!=='GET')return reply({error:'Use GET.'},405);
  const url=new URL(request.url),state=url.searchParams.get('state'),token=sessionToken(request);
  if(!validToken(state)||!token||url.origin!==new URL(DISCORD_CALLBACK).origin)return redirect('expired');
  const user=await getUser(request,env);
  if(!user)return redirect('expired');
  const hash=await tokenHash(state),sessionHash=await tokenHash(token);
  // Atomically consume before any external request: codes cannot be replayed,
  // including after a cancelled, failed, or concurrent callback.
  const flow=await useDatabase(env,async db=>{
    const row=await db.collection('discordLinkStates').findOne({_id:hash,userId:user._id,sessionHash,used:false,expiresAt:{$gt:new Date()}});
    if(!row)return null;
    const result=await db.collection('discordLinkStates').updateOne({_id:hash,used:false},{$set:{used:true}});
    return result.matchedCount?row:null;
  });
  if(!flow)return redirect('expired');
  if(url.searchParams.has('error'))return redirect('cancelled');
  const code=url.searchParams.get('code');
  if(!discordConfigured(env)||!code||code.length>2048)return redirect('unavailable');
  let accessToken,stage='token_exchange',httpStatus=null,providerError=null;
  try{
    const response=await requestDiscord('https://discord.com/api/oauth2/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:env.DISCORD_CLIENT_ID,client_secret:env.DISCORD_CLIENT_SECRET,grant_type:'authorization_code',code,redirect_uri:DISCORD_CALLBACK})});
    httpStatus=response.status;
    if(!response.ok){
      const failure=await response.json().catch(()=>null);
      if(['invalid_request','invalid_client','invalid_grant','unauthorized_client','unsupported_grant_type','invalid_scope'].includes(failure?.error))providerError=failure.error;
      throw Error();
    }
    stage='token_response';
    const tokens=await response.json();accessToken=tokens.access_token;
    if(typeof accessToken!=='string'||!tokens.scope?.split(' ').includes('identify'))throw Error();
    stage='identity_request';httpStatus=null;
    const identityResponse=await requestDiscord('https://discord.com/api/v10/users/@me',{headers:{Authorization:'Bearer '+accessToken}});
    httpStatus=identityResponse.status;
    if(!identityResponse.ok)throw Error();
    stage='identity_response';
    const identity=await identityResponse.json();
    if(!/^\d{17,22}$/.test(identity.id)||typeof identity.username!=='string'||identity.bot)throw Error();
    stage='account_transaction';httpStatus=null;
    const result=await useDatabase(env,async db=>{
      await indexes(db);const session=db.client.startSession();let result='expired';
      try{await session.withTransaction(async()=>{
        result='expired';
        const fresh=await db.collection('users').findOne({_id:user._id},{session});
        const login=await db.collection('sessions').findOne({tokenHash:sessionHash,userId:user._id,expiresAt:{$gt:new Date()}},{session});
        if(!fresh||!login||(fresh.credentialVersion||0)!==flow.credentialVersion||(login.credentialVersion||0)!==flow.credentialVersion||(fresh.discordRevision||0)!==flow.revision||fresh.discord?.id)return;
        if(activeBan(fresh)||activeBan(user)){result='banned';return;}
        if(!acceptedPolicy(fresh)){result='policy';return;}
        const owner=await db.collection('discordIdentities').findOne({_id:identity.id},{session});
        if(owner&&String(owner.userId)!==String(user._id)){result='in_use';return;}
        if(!owner)await db.collection('discordIdentities').insertOne({_id:identity.id,userId:user._id,firstLinkedAt:new Date()},{session});
        // Touch the user in this transaction, serializing against unlink,
        // moderation, password resets and other in-flight authorizations.
        await db.collection('users').updateOne({_id:user._id},{$set:{discord:{id:identity.id,username:identity.username.slice(0,80),linkedAt:new Date()}},$inc:{discordRevision:1,'moderation.authVersion':1}},{session});
        result='connected';
      });}finally{await session.endSession();}
      return result;
    });
    return redirect(result);
  }catch(error){
    // Never log provider bodies, URLs, credentials, codes, state or identity data.
    console.error('discord_link_failed',{stage,httpStatus,providerError,databaseCode:Number.isInteger(error?.code)?error.code:null,timeout:error?.name==='TimeoutError'});
    return redirect(error?.code===11000?'in_use':'unavailable');
  }
  finally{
    // No OAuth access or refresh tokens are saved. Revoke the temporary grant.
    if(accessToken)try{await requestDiscord('https://discord.com/api/oauth2/token/revoke',{method:'POST',body:new URLSearchParams({client_id:env.DISCORD_CLIENT_ID,client_secret:env.DISCORD_CLIENT_SECRET,token:accessToken,token_type_hint:'access_token'})});}catch{}
  }
}

export async function handleAccountDiscord(request,env,getUser,useDatabase,verifyPassword){
  const path=new URL(request.url).pathname;
  if(path==='/api/account/discord/callback')return callback(request,env,getUser,useDatabase);
  if(path==='/api/account/discord/browser')return new Response(null,{status:303,headers:{Location:'/account?discord=browser#discord-settings','Cache-Control':'no-store'}});
  if(!['/api/account/discord','/api/account/discord/start','/api/account/discord/unlink'].includes(path))return reply({error:'Not found.'},404);
  if(path==='/api/account/discord'?request.method!=='GET':request.method!=='POST')return reply({error:'Method not allowed.'},405);
  if(request.method==='POST'&&request.headers.get('Origin')!==new URL(request.url).origin)return reply({error:'Forbidden.'},403);
  const user=await getUser(request,env);if(!user)return reply({error:'Log in first.'},401);
  if(request.method==='GET')return useDatabase(env,async db=>{
    const fresh=await db.collection('users').findOne({_id:user._id},{projection:{discord:1,policyAcceptance:1,twoFactor:1}});
    if(!fresh)return reply({error:'Log in again.'},401);
    return reply({...communityStatus(fresh,env),discord:fresh.discord?{username:fresh.discord.username,linkedAt:fresh.discord.linkedAt}:null,twoFactorEnabled:fresh.twoFactor?.enabled===true});
  });
  if(env.PORTABLE_CLIENT&&path.endsWith('/start'))return reply({error:'To connect Discord, open My Account on the EpikBlox website in your browser. Your connection will also apply in the app and proxy.'},409);
  if(path.endsWith('/start')&&(!discordConfigured(env)||new URL(request.url).origin!==new URL(DISCORD_CALLBACK).origin))return reply({error:'Discord linking is waiting for the site owner to finish setup. Please try again later.',code:'DISCORD_NOT_CONFIGURED'},503);
  if(request.headers.get('Content-Type')?.split(';')[0]!=='application/json')return reply({error:'Expected JSON.'},415);
  let input;try{input=await inputOf(request);}catch{return reply({error:'Invalid request.'},400);}
  if(typeof input.password!=='string'||!input.password||input.password.length>128)return reply({error:'Enter your current EpikBlox password.'},400);
  const token=sessionToken(request);if(!token)return reply({error:'Log in again.'},401);
  const sessionHash=await tokenHash(token);
  const response=await useDatabase(env,async db=>{
    await indexes(db);const users=db.collection('users'),fresh=await users.findOne({_id:user._id});
    if(!fresh)return reply({error:'Log in again.'},401);
    const attempt=await consumeLoginAttempt(db,request,env,fresh.usernameKey||fresh.username);
    if(!attempt.allowed)return reply({error:'Too many attempts. Wait before trying again.'},429);
    if(!await verifyPassword(input.password,fresh.password))return reply({error:'Your current password is incorrect.'},400);
    const state=randomToken(),stateHash=await tokenHash(state),session=db.client.startSession();let result;
    try{await session.withTransaction(async()=>{
      result=null;const current=await users.findOne({_id:user._id},{session});
      if(!current||(fresh.credentialVersion||0)!==(current.credentialVersion||0)){result=reply({error:'Your account changed. Log in and try again.'},409);return;}
      if(path.endsWith('/start')){
        if(activeBan(current)||activeBan(user)){result=reply({error:'An active ban prevents linking. You can appeal at /appeals.'},403);return;}
        if(!acceptedPolicy(current)){result=reply({error:'Agree to the updated Terms first.'},403);return;}
        if(current.discord?.id){result=reply({error:'Disconnect your current Discord account before changing it.'},409);return;}
      }
      if(!await consumeSecondFactor(db,env,current,input.code,{session})){result=reply({error:'Enter a fresh authenticator code or unused recovery code.'},400);return;}
      const revision=(current.discordRevision||0)+1;
      await users.updateOne({_id:user._id},{$set:{discordRevision:revision,...(path.endsWith('/unlink')?{discord:null}:{})},...(path.endsWith('/unlink')?{$inc:{'moderation.authVersion':1}}:{})},{session});
      await db.collection('discordLinkStates').deleteMany({userId:user._id},{session});
      if(path.endsWith('/unlink')){result=reply({disconnected:true});return;}
      await db.collection('discordLinkStates').insertOne({_id:stateHash,userId:user._id,sessionHash,credentialVersion:current.credentialVersion||0,revision,used:false,expiresAt:new Date(Date.now()+600000)},{session});
      const authorization=new URL('https://discord.com/oauth2/authorize');
      authorization.search=new URLSearchParams({response_type:'code',client_id:env.DISCORD_CLIENT_ID,redirect_uri:DISCORD_CALLBACK,scope:'identify',state,prompt:'consent'});
      result=reply({url:authorization.href});
    });}finally{await session.endSession();}
    return result;
  });
  if(path.endsWith('/unlink')&&response.ok)await notifyModeration(env,user._id,'kick');
  return response;
}
