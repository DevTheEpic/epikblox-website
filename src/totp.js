const encoder=new TextEncoder(),alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const securitySecret=env=>env.ACCOUNT_SECURITY_SECRET||env.MULTIPLAYER_SECRET;
const bytes=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
const base64=value=>btoa(String.fromCharCode(...value));
export async function tokenHash(value){return base64(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value)))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');}
export function randomToken(){return base64(crypto.getRandomValues(new Uint8Array(32))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');}
export function newAuthenticatorSecret(){
  const values=crypto.getRandomValues(new Uint8Array(20));let bits=0,value=0,result='';
  for(const byte of values){value=(value<<8)|byte;bits+=8;while(bits>=5){result+=alphabet[(value>>>(bits-5))&31];bits-=5;}}return result;
}
function decodeSecret(secret){let bits=0,value=0,result=[];for(const char of secret){const n=alphabet.indexOf(char);if(n<0)throw Error('Invalid secret.');value=(value<<5)|n;bits+=5;if(bits>=8){result.push((value>>>(bits-8))&255);bits-=8;}}return new Uint8Array(result);}
export async function totp(secret,counter,digits=6){
  const data=new Uint8Array(8);let n=BigInt(counter);for(let i=7;i>=0;i--){data[i]=Number(n&255n);n>>=8n;}
  const key=await crypto.subtle.importKey('raw',decodeSecret(secret),{name:'HMAC',hash:'SHA-1'},false,['sign']);
  const hash=new Uint8Array(await crypto.subtle.sign('HMAC',key,data)),offset=hash.at(-1)&15;
  return String((((hash[offset]&127)<<24)|(hash[offset+1]<<16)|(hash[offset+2]<<8)|hash[offset+3])%10**digits).padStart(digits,'0');
}
async function encryptionKey(env){
  const secret=securitySecret(env);if(typeof secret!=='string'||secret.length<32)throw Error('Account security is unavailable.');
  const hash=await crypto.subtle.digest('SHA-256',encoder.encode('epikblox-authenticator-v1:'+secret));
  return crypto.subtle.importKey('raw',hash,'AES-GCM',false,['encrypt','decrypt']);
}
export async function encryptSecret(env,userId,value){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(String(userId))},await encryptionKey(env),encoder.encode(value));
  return {iv:base64(iv),cipher:base64(new Uint8Array(cipher))};
}
export async function decryptSecret(env,userId,record){
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(record.iv),additionalData:encoder.encode(String(userId))},await encryptionKey(env),bytes(record.cipher));
  return new TextDecoder().decode(plain);
}
export async function matchingCounter(secret,code,now=Date.now()){
  if(typeof code!=='string'||!/^\d{6}$/.test(code))return null;
  const counter=Math.floor(now/30000);
  for(const step of [counter,counter-1,counter+1])if(step>=0&&await totp(secret,step)===code)return step;
  return null;
}
export async function consumeSecondFactor(db,env,user,input,options={}){
  const factor=user.twoFactor;if(!factor?.enabled)return true;
  if(typeof input!=='string')return false;const code=input.trim().replaceAll(' ','');
  if(/^[a-f0-9]{32}$/i.test(code)){
    const hash=await tokenHash(code.toLowerCase());
    const result=await db.collection('users').updateOne({_id:user._id,'twoFactor.enabled':true,'twoFactor.version':factor.version,'twoFactor.recoveryHashes':hash},{$pull:{'twoFactor.recoveryHashes':hash}},options);
    return result.matchedCount===1;
  }
  let secret;try{secret=await decryptSecret(env,user._id,factor.secret);}catch{return false;}
  const counter=await matchingCounter(secret,code);if(counter===null)return false;
  const result=await db.collection('users').updateOne({_id:user._id,'twoFactor.enabled':true,'twoFactor.version':factor.version,$or:[{'twoFactor.lastCounter':{$lt:counter}},{'twoFactor.lastCounter':{$exists:false}}]},{$set:{'twoFactor.lastCounter':counter}},options);
  return result.matchedCount===1;
}
