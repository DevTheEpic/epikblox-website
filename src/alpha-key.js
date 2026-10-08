export async function validAlphaKey(value,env={}){
  const key=env.Account_Key;
  if(typeof value!=='string'||!value||value.length>128||typeof key!=='string'||!key.trim()||key.length>128)return false;
  // Only the runtime secret is accepted. No shipped key or fallback fingerprint.
  const encoder=new TextEncoder(),[expected,actual]=await Promise.all([key,value].map(async text=>new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(text)))));
  let difference=0;for(let i=0;i<expected.length;i++)difference|=expected[i]^actual[i];
  return difference===0;
}
