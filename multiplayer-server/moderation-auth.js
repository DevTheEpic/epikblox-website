const encoder=new TextEncoder();
const key=secret=>crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
const message=(purpose,time,body)=>encoder.encode('epikblox-moderation:'+purpose+'\n'+time+'\n'+body);
export async function signModerationRequest(secret,body,purpose,now=Date.now()) {
  if(typeof secret!=='string'||secret.length<32)throw new Error('Missing moderation secret');
  const time=String(now),signature=await crypto.subtle.sign('HMAC',await key(secret),message(purpose,time,body));
  return {'Content-Type':'application/json','X-Epik-Time':time,'X-Epik-Signature':Array.from(new Uint8Array(signature),n=>n.toString(16).padStart(2,'0')).join('')};
}
export async function verifyModerationRequest(secret,body,headers,purpose,now=Date.now()) {
  if(typeof secret!=='string'||secret.length<32)return false;
  const time=headers.get('X-Epik-Time'),signature=headers.get('X-Epik-Signature');
  if(!/^\d{13}$/.test(time||'')||Math.abs(now-Number(time))>30000||!/^[a-f0-9]{64}$/.test(signature||''))return false;
  return crypto.subtle.verify('HMAC',await key(secret),Uint8Array.from(signature.match(/../g),n=>parseInt(n,16)),message(purpose,time,body));
}
