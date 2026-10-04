export const FACE_MAX_BYTES=262144;
export const MAX_FACES=100;
export const RESERVED_FACES=new Set(['smile','frown']);
export const faceSlug=name=>name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,32).replace(/-+$/g,'');
export const encodeFace=bytes=>{
  let text='';
  for(let i=0;i<bytes.length;i+=8192)text+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(text);
};
export const faceImageType=bytes=>{
  const png=[0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a];
  if(bytes.length>8&&png.every((value,i)=>bytes[i]===value))return 'image/png';
  const text=(start,end)=>String.fromCharCode(...bytes.slice(start,end));
  if(bytes.length>12&&text(0,4)==='RIFF'&&text(8,12)==='WEBP')return 'image/webp';
  return null;
};
