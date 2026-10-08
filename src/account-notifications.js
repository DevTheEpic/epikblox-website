import {brandedMessage,SITE_ORIGIN} from './account-mail.js';
import {normalizeEmail,emailDeliveryAvailable,deliverAccountEmail} from './account-email.js';
import {ensureDatabaseSetup} from './database-setup.js';
import {tokenHash} from './totp.js';

const HOUR=3600000,MAX_ATTEMPTS=8;
const date=value=>new Date(value).toUTCString();
async function queue(db,env,user,id,content,options={}){
  const email=normalizeEmail(user?.emailKey);
  if(!emailDeliveryAvailable(env)||!email||!user.emailVerifiedAt)return false;
  const now=Date.now();
  // A committed event is stored once. Retries reuse both its body and provider key.
  await db.collection('accountMail').updateOne({_id:id},{$setOnInsert:{
    userId:user._id,emailKey:email,content,status:'pending',attempts:0,
    createdAt:new Date(now),nextAttemptAt:new Date(now),leaseUntil:new Date(0),
    deliverUntil:new Date(now+12*HOUR),purgeAt:new Date(now+48*HOUR)
  }},{...options,upsert:true});
  return true;
}
export function queueLoginEmail(db,env,user,eventId,at=new Date()){
  return queue(db,env,user,'login/'+eventId,{
    subject:'New login to your EpikBlox account',
    ...brandedMessage({title:'New account login',body:'Your EpikBlox account was just signed in to successfully.',
      details:[{label:'Character',value:user.username},{label:'Time',value:date(at)}],
      link:SITE_ORIGIN+'/forgot',button:'Reset password',
      footer:'If this was you, no action is needed. If you do not recognize this login, reset your password and review two-factor authentication in My Account. Never share your password or codes.'})
  });
}
export async function queueBanEmail(db,env,user,ban,{ipOnly=false,session}={}){
  if(!ban)return false;
  const id='ban/'+await tokenHash(JSON.stringify([String(user._id),ban.issuedAt,ban.expiresAt,ban.reason,ban.note||'',ipOnly]));
  const network=ipOnly||user.networkKeys?.some(key=>/^[a-f0-9]{64}$/.test(key));
  return queue(db,env,user,id,{
    subject:ipOnly?'EpikBlox IP ban notice':'EpikBlox account ban notice',
    ...brandedMessage({title:ipOnly?'IP ban notice':'Account ban notice',
      body:ipOnly?'A network associated with your EpikBlox account is banned. You cannot play games while this restriction is active.':'Your EpikBlox account has been banned. You cannot play games while this ban is active.',
      details:[{label:'Character',value:user.username},{label:'Reviewed',value:date(ban.issuedAt)},
        {label:'Reason',value:ban.reason},{label:'Moderator note',value:ban.note||'No additional note.'},
        {label:'Ban ends',value:ban.expiresAt?date(ban.expiresAt):'Permanent'},
        ...(network?[{label:'IP restriction',value:'This ban also restricts networks associated with the account.'}]:[])],
      link:SITE_ORIGIN+'/appeals',button:'Appeal this ban',
      footer:'Think this was a mistake? You can submit an account or IP ban appeal for another moderator to review. Never share your password or codes.'})
  },session?{session}:{});
}
async function indexes(db){
  await ensureDatabaseSetup(db,'account-mail-v1',()=>Promise.all([
    db.collection('accountMail').createIndex({status:1,nextAttemptAt:1},{name:'pending_account_mail'}),
    db.collection('accountMail').createIndex({purgeAt:1},{expireAfterSeconds:0,name:'expire_account_mail'})
  ]));
}
export async function flushAccountEmails(env,useDatabase,{now=Date.now(),limit=6}={}){
  if(!emailDeliveryAvailable(env))return {sent:0};
  return useDatabase(env,async db=>{
    await indexes(db);
    const jobs=db.collection('accountMail'),due={status:'pending',nextAttemptAt:{$lte:new Date(now)},leaseUntil:{$lte:new Date(now)},deliverUntil:{$gt:new Date(now)},attempts:{$lt:MAX_ATTEMPTS}};
    const rows=await jobs.find(due).sort({nextAttemptAt:1}).limit(Math.min(6,Math.max(1,limit))).toArray();
    let sent=0;
    for(const job of rows){
      const claim=await jobs.updateOne({_id:job._id,...due,attempts:job.attempts},{$inc:{attempts:1},$set:{leaseUntil:new Date(now+120000)}});
      if(!claim.matchedCount)continue;
      // Never send to a replaced address or to an account that no longer exists.
      const user=await db.collection('users').findOne({_id:job.userId,emailKey:job.emailKey,emailVerifiedAt:{$gt:new Date(0)}},{projection:{_id:1}});
      if(!user){await jobs.updateOne({_id:job._id},{$set:{status:'cancelled',leaseUntil:new Date(0)}});continue;}
      try{
        await deliverAccountEmail(env,job.emailKey,job.content,'notice/'+job._id);
        await jobs.updateOne({_id:job._id},{$set:{status:'sent',sentAt:new Date(),leaseUntil:new Date(0)}});sent++;
      }catch{
        // Keep provider errors and credentials private; retry later in a bounded batch.
        await jobs.updateOne({_id:job._id},{$set:{nextAttemptAt:new Date(now+Math.min(HOUR,300000*2**job.attempts)),leaseUntil:new Date(0)}});
      }
    }
    return {sent};
  });
}
export async function startAccountMailDelivery(env,useDatabase,context){
  const work=flushAccountEmails(env,useDatabase).catch(()=>{console.error('Account email delivery is waiting for retry.');});
  if(context?.waitUntil){context.waitUntil(work);return;}
  await work;
}
