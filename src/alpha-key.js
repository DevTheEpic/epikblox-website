const fingerprint='9274a37cc015d6c6a3edb2e290a76ba65454ca3f06eafb542eddc4152b16666e';
export async function validAlphaKey(value,env={}){
  if(typeof value!=='string'||value.length>128)return false;
  const expected=env.ALPHA_KEY_SHA256??fingerprint;
  if(typeof expected!=='string'||!/^[a-f0-9]{64}$/.test(expected))return false;
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)));
  const actual=Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('');
  let difference=0;for(let i=0;i<expected.length;i++)difference|=expected.charCodeAt(i)^actual.charCodeAt(i);
  return difference===0;
}
