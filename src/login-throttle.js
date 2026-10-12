import {presentationAssets} from './site-presentation.js';
import {networkKey} from './network-bans.js';

const WINDOW=300000,encoder=new TextEncoder();
const hash=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value)))].map(v=>v.toString(16).padStart(2,'0')).join('');
export async function consumeLoginAttempt(db,request,env,username,now=Date.now()){
  const network=await networkKey(request,env);
  const account=await hash(username.trim().toLowerCase()),start=Math.floor(now/WINDOW)*WINDOW;
  // Persistent, atomic increments work across Worker isolates and portable login.
  // No password, raw IP, or username is stored in these short-lived counters.
  const buckets=[...(network?[['network:'+network,60]]:[]),['account:'+account,30],['pair:'+(network||'unavailable')+':'+account,10]];
  for(const [key,limit] of buckets){
    const _id=key+':'+start,collection=db.collection('loginAttempts');
    const update={$inc:{count:1},$setOnInsert:{expiresAt:new Date(start+WINDOW*2)}};
    try{await collection.updateOne({_id},update,{upsert:true});}
    catch(error){if(error?.code!==11000)throw error;await collection.updateOne({_id},{$inc:{count:1}});}
    const record=await collection.findOne({_id});
    if(!record||record.count>limit)return {allowed:false,retryAfter:Math.max(1,Math.ceil((start+WINDOW-now)/1000))};
  }
  return {allowed:true};
}
export function throttledLogin(retryAfter){
  return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign in - EpikBlox</title><link rel="stylesheet" href="/site.css">'+presentationAssets+'</head><body><main><h1>Too many sign-in attempts</h1><p>Please wait '+retryAfter+' seconds and try again.</p><a href="/login">Return to sign in</a></main></body></html>',{status:429,headers:{'Content-Type':'text/html; charset=utf-8','Retry-After':String(retryAfter),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
}
