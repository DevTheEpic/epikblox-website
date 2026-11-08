import {canonicalPagePath130} from '../epikblox-blank/public/site-paths130.js';
export function tempOriginalPath(path) {
 if(path==='/temp'||path==='/temp/')return '/home';
 if(!path.startsWith('/temp/'))return null;
 const plain=path.slice(5);
 if(/^\/downloads(?:\/|\/index\.html)?$/.test(plain))return '/download';
 return canonicalPagePath130(plain);
}
export function tempURL(value,base) {
 if(typeof value!=='string'||!value||/^[#?]/.test(value)||/[\\\u0000-\u0020]/.test(value))return value;
 try {
  const url=new URL(value,base),origin=new URL(base).origin;
  if(url.origin!==origin||!/^https?:$/.test(url.protocol))return value;
  const path=tempOriginalPath(url.pathname)||canonicalPagePath130(url.pathname);
  if(!path)return value;
  return (path==='/home'?'/temp':path==='/download'?'/temp/downloads':'/temp'+path)+url.search+url.hash;
 }catch{return value;}
}
export function tempClientURL(value,base) {
 try {
  const url=new URL(value,base);
  if(url.origin!==new URL(base).origin||!/^https?:$/.test(url.protocol)||!url.pathname.endsWith('.js')||url.pathname.startsWith('/temp/'))return value;
  return '/temp/_client'+url.pathname+url.search;
 }catch{return value;}
}
