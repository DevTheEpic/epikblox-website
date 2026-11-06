import {renderAvatarSVG} from './avatar-svg.js';
import {BUILT_IN_FACES,cleanFace,faceImageUrl} from '../epikblox-blank/public/faces.js';

const cache=new Map(),pending=new Map();let cacheBytes=0,active=0;
const waiting=[];
// Reuse complete uploaded files across friends, profile and catalog renders.
// Revision keys and a short TTL preserve edits; rejected requests never stick.
const resources=new Map(),resourcePending=new Map();let resourceBytes=0;
async function portraitResource(path,revision,url,fetchResource){
 const key=path+':'+(revision||''),hit=resources.get(key);
 if(hit&&hit.until>Date.now()){resources.delete(key);resources.set(key,hit);return hit.value;}
 if(hit){resources.delete(key);resourceBytes-=hit.size;}
 if(!resourcePending.has(key))resourcePending.set(key,(async()=>{
  const response=await fetchResource(new Request(new URL(path,url),{signal:AbortSignal.timeout(12000)}));
  if(!response.ok)throw Error('Portrait asset unavailable');
  const bytes=new Uint8Array(await response.arrayBuffer());if(bytes.length>8*1024*1024)throw Error('Portrait asset too large');
  const value={data:base64(bytes),type:response.headers.get('Content-Type')},size=value.data.length*2;
  if(size<=16*1024*1024){while(resources.size&&(resources.size>=48||resourceBytes+size>16*1024*1024)){const first=resources.keys().next().value;resourceBytes-=resources.get(first).size;resources.delete(first);}resources.set(key,{value,size,until:Date.now()+60000});resourceBytes+=size;}
  return value;
 })().finally(()=>resourcePending.delete(key)));
 return resourcePending.get(key);
}
async function reserveRender(){
 if(active<2){active++;return;}
 if(waiting.length>=16)throw Error('Portrait queue full');
 await new Promise(resolve=>waiting.push(resolve));
}
function releaseRender(){const next=waiting.shift();if(next)next();else active--;}
const base64=bytes=>{let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s);};
export const thumbnailUnavailable=()=>new Response(null,{status:503,headers:{'Cache-Control':'no-store','Retry-After':'2'}});

export async function avatarThumbnail(request,data,env,fetchResource,render=renderAvatarSVG){
 const url=new URL(request.url),view=url.searchParams.get('view');
 if(view&&view!=='headshot')return new Response(null,{status:400});
 const format=url.searchParams.get('format');if(format&&!['png','svg'].includes(format))return new Response(null,{status:400});
 const png=format==='png';
 const headshot=!!data.profile.username&&view==='headshot';
 // Callers check authoritative public visibility before entering this cache.
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('avatar-v91:'+JSON.stringify({...data,headshot})));
 const version=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join(''),etag='"'+version+(png?'-png':'')+'"';
 const headers={'Content-Type':png?'image/png':'image/svg+xml; charset=utf-8','Cache-Control':'public, max-age=60',ETag:etag,'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox"};
 if(request.headers.get('If-None-Match')?.replace(/^W\//,'')===etag)return new Response(null,{status:304,headers});
 let hit=cache.get(version);
 if(!hit){
  let work=pending.get(version);
  if(!work){
   work=(async()=>{
    await reserveRender();
    try{
    const items=data.items.map(item=>({...item}));
    const resource=(path,revision)=>portraitResource(path,revision,url,fetchResource);
    for(let i=0;i<items.length;i+=3)await Promise.all(items.slice(i,i+3).map(async item=>Object.assign(item,await resource(`/api/catalog/creations/${item._id}/${['accessory','package'].includes(item.kind)?'model':'image'}`,item.updatedAt))));
    const face=cleanFace(data.profile.face);
    if(data.profile.username&&!BUILT_IN_FACES.includes(face))items.push({kind:'face',...await resource(faceImageUrl(face))});
    const svg=await render(data.profile,items,env,{catalog:data.catalog,headshot,raster:true}),value={svg,size:svg.length*2};
    if(value.size<=12*1024*1024){
     while(cache.size&&(cache.size>=48||cacheBytes+value.size>12*1024*1024)){const first=cache.keys().next().value;cacheBytes-=cache.get(first).size;cache.delete(first);}
     cache.set(version,value);cacheBytes+=value.size;
    }
    return value;
    }finally{releaseRender();}
   })().finally(()=>{pending.delete(version);});pending.set(version,work);
  }
  try{hit=await work;}catch{return thumbnailUnavailable();}
 }else{cache.delete(version);cache.set(version,hit);}
 if(png){const encoded=/<image\b[^>]*\bhref="data:image\/png;base64,([A-Za-z0-9+/=]+)"/.exec(hit.svg)?.[1];if(!encoded)return thumbnailUnavailable();return new Response(request.method==='HEAD'?null:Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)),{headers});}
 return new Response(request.method==='HEAD'?null:hit.svg,{headers});
}
