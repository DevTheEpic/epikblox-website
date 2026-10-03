// Shared, browser-safe face identifiers. Upload/database handlers live in src/faces.js.
export const BUILT_IN_FACES=Object.freeze(['Smile','Frown']);
export function isFaceId(value){
  return typeof value==='string'&&(BUILT_IN_FACES.includes(value)||
    (value.length<=32&&!['smile','frown'].includes(value)&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)));
}
export const cleanFace=value=>isFaceId(value)?value:'Smile';
export function faceImageUrl(value){
  const face=cleanFace(value);
  if(face==='Smile')return '/src/Face.webp';
  if(face==='Frown')return '/src/Frown.webp';
  return '/api/faces/'+encodeURIComponent(face)+'/image';
}
