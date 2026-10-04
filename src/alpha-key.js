const fingerprint='1df05baa483c346c400a572af8c9684039657aab0460572075461b4dbc415f2d';
export async function validAlphaKey(value){
  if(typeof value!=='string'||value.length>128)return false;
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)));
  const actual=Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('');
  let difference=0;for(let i=0;i<fingerprint.length;i++)difference|=fingerprint.charCodeAt(i)^actual.charCodeAt(i);
  return difference===0;
}
