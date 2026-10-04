export const ACCESSORY_ATTACHMENTS=Object.freeze(['head','body','leftarm','rightarm','leftleg','rightleg']);
export const DEFAULT_FIT=Object.freeze({position:Object.freeze([0,0,0]),rotation:Object.freeze([0,0,0]),scale:Object.freeze([1,1,1])});
export function cleanAccessoryFit(value){
  if(value===undefined||value===null)return {position:[0,0,0],rotation:[0,0,0],scale:[1,1,1]};
  if(typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['position','rotation','scale'].includes(k)))return null;
  const result={};
  for(const key of ['position','rotation','scale']){
    const a=value[key]??DEFAULT_FIT[key],min=key==='scale'?.1:key==='rotation'?-180:-4,max=key==='scale'?4:key==='rotation'?180:4;
    if(!Array.isArray(a)||a.length!==3||a.some(n=>typeof n!=='number'||!Number.isFinite(n)||n<min||n>max))return null;
    result[key]=a.map(n=>Math.round(n*1000)/1000);
  }
  return result;
}
