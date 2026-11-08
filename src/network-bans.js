import {presentationAssets} from './site-presentation.js';
// Network identifiers never leave server code or appear in public user data.
export const TRUSTED_NETWORK_KEY=Symbol('trusted-network-key');
const encoder=new TextEncoder(),requests=new WeakMap();
export async function networkKey(request,env){
  if(TRUSTED_NETWORK_KEY in env)return env[TRUSTED_NETWORK_KEY];
  if(!requests.has(request))requests.set(request,deriveNetworkKey(request,env));
  return requests.get(request);
}
async function deriveNetworkKey(request,env){
  // cf is runtime metadata. Do not trust browser-supplied forwarding headers.
  if(!request.cf||request.headers.has('CF-Worker'))return null;
  const connecting=request.headers.get('CF-Connecting-IP');
  const pseudoIPv4=connecting&&/^\d+\.\d+\.\d+\.\d+$/.test(connecting)&&Number(connecting.split('.')[0])>=240;
  const raw=pseudoIPv4?request.headers.get('CF-Connecting-IPv6'):connecting;
  if(!raw||['2a06:98c0::103','2a06:98c0:3600::103'].includes(raw))return null;
  return networkKeyForAddress(raw,env);
}
// Callers outside Workers must establish the address from their trusted edge,
// never from an arbitrary client-supplied network-key or forwarding header.
export async function networkKeyForAddress(raw,env){
  if(typeof raw!=='string'||!raw)return null;
  let ip;
  try{
    if(raw.includes(':')){
      if(!/^[0-9a-f:.]+$/i.test(raw))return null;
      ip=new URL('http://['+raw+']/').hostname.toLowerCase();
    }else{
      const parts=raw.split('.');
      if(parts.length!==4||parts.some(p=>!/^\d{1,3}$/.test(p)||Number(p)>255))return null;
      ip=parts.map(Number).join('.');
    }
  }catch{return null;}
  const secret=env.MODERATION_IP_SECRET||env.MULTIPLAYER_SECRET;
  if(typeof secret!=='string'||secret.length<32)return null;
  const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const signature=await crypto.subtle.sign('HMAC',key,encoder.encode('epikblox-network-v1:'+ip));
  return [...new Uint8Array(signature)].map(v=>v.toString(16).padStart(2,'0')).join('');
}
const validKey=key=>typeof key==='string'&&/^[a-f0-9]{64}$/.test(key);
export async function findNetworkBan(db,keys,options={}){
  const values=[...new Set((keys||[]).filter(validKey))];
  if(!values.length)return null;
  return db.collection('networkBans').findOne({key:{$in:values},$or:[{expiresAt:null},{expiresAt:{$gt:new Date()}}]},options);
}
export async function setNetworkBan(db,user,ban,options={}){
  const sourceId=String(user._id);
  await db.collection('networkBans').deleteMany({sourceId},options);
  if(!ban)return;
  for(const key of new Set((user.networkKeys||[]).filter(validKey))){
    const id=sourceId+':'+key,exception=await db.collection('networkBanExceptions').findOne({_id:id},options);
    if(exception?.banVersion===networkBanVersion(ban))continue;
    await db.collection('networkBans').updateOne({_id:id},{$set:{sourceId,key,reason:ban.reason,note:ban.note||'',issuedAt:ban.issuedAt,expiresAt:ban.expiresAt||null,by:ban.by||null}},{...options,upsert:true});
  }
}
export async function rememberNetwork(db,user,key,options={}){
  if(!user||!validKey(key)||user.networkKeys?.includes(key))return;
  // Keep a bounded set of recent authenticated addresses, separate from public data.
  user.networkKeys=[...(user.networkKeys||[]).filter(validKey).filter(k=>k!==key).slice(-9),key];
  await db.collection('users').updateOne({_id:user._id},{$set:{networkKeys:user.networkKeys}},options);
}
export const networkBanVersion=ban=>JSON.stringify([ban?.issuedAt?new Date(ban.issuedAt).toISOString():null,ban?.expiresAt?new Date(ban.expiresAt).toISOString():null,ban?.reason||'',ban?.note||'']);
export function networkBlockedResponse(request){
  if(request?.headers.get('Accept')?.includes('text/html'))return new Response('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>IP ban - EpikBlox</title><link rel="stylesheet" href="/moderation.css">'+presentationAssets+'</head><body><main><h1>IP ban</h1><p>This network is currently blocked from creating accounts.</p><p><a href="/appeals">Appeal this IP ban</a> — no login is required.</p><p><a href="/login">Log in to an existing account</a></p></main></body></html>',{status:403,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  return Response.json({code:'NETWORK_BANNED',banned:true,error:'This network is banned. You can appeal at /appeals.',appealUrl:'/appeals'},{status:403,headers:{'Cache-Control':'no-store'}});
}
