const fingerprint='8c554156079d4223ef6f971eaa08cac758b9cbde7d874cba23dcf65c31aee467';
export async function validAlphaKey(value){
  if(typeof value!=='string'||value.length>128)return false;
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)));
  const actual=Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('');
  let difference=0;for(let i=0;i<fingerprint.length;i++)difference|=fingerprint.charCodeAt(i)^actual.charCodeAt(i);
  return difference===0;
}
