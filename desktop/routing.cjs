const fs=require('node:fs/promises');
const path=require('node:path');
const {createReadStream}=require('node:fs');
const {Readable}=require('node:stream');
const SITE='https://epikblox-website.justusguy421.workers.dev';
const official=new Map([['test','crossroads'],['crossroads','crossroads'],['doomspire','doomspire'],['fencing','fencing'],['midnight-sword-fight','midnight-sword-fight'],['speeding-wall','speeding-wall'],['moon-falling','moon-falling'],['terrian-test','terrian-test'],['teapots-of-doom','teapots-of-doom']]);
function safeWebURL(value){try{const u=new URL(value);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password?u:null;}catch{return null;}}
function gameRoute(url){
 const u=safeWebURL(url);if(!u||u.origin!==SITE)return null;
 const community=/^\/play\/community\/([1-9]\d{0,14})(?:\/[^/]+)?\/?$/.exec(u.pathname);
 if(community)return {attribute:'data-community',id:community[1]};
 const match=/^\/play\/([^/]+)\/?$/.exec(u.pathname),id=match&&official.get(match[1]);
 return id?{attribute:'data-game',id}:null;
}
function isGameLocation(url){const u=safeWebURL(url);return !!u&&u.origin===SITE&&(u.pathname.startsWith('/play/')||/^\/build(?:\/|$)/.test(u.pathname));}
function createRouter({engineRoot,manifest,gameHTML,remoteFetch,isPlaying=()=>false}){
 const root=path.resolve(engineRoot);
 async function localFile(key,request){
  const entry=manifest.files[key];if(!entry)return null;
  const filename=path.resolve(root,'.'+key);if(!filename.startsWith(root+path.sep))return new Response('Not found',{status:404});
  const {size}=await fs.stat(filename);let start=0,end=size-1,status=200;
  const headers={'Content-Type':entry.type,'X-Content-Type-Options':'nosniff','Cache-Control':'private, max-age=31536000, immutable','Accept-Ranges':'bytes'};
  const range=request.headers.get('range');
  if(range){const m=/^bytes=(\d*)-(\d*)$/.exec(range);if(!m||(!m[1]&&!m[2]))return new Response(null,{status:416,headers:{'Content-Range':`bytes */${size}`}});
   if(!m[1])start=Math.max(0,size-Number(m[2]));else start=Number(m[1]);
   if(m[1]&&m[2])end=Math.min(end,Number(m[2]));
   if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||start>=size)return new Response(null,{status:416,headers:{'Content-Range':`bytes */${size}`}});
   status=206;headers['Content-Range']=`bytes ${start}-${end}/${size}`;
  }
  headers['Content-Length']=String(Math.max(0,end-start+1));
  return new Response(request.method==='HEAD'||!size?null:Readable.toWeb(createReadStream(filename,{start,end})),{status,headers});
 }
 return async request=>{
  const u=safeWebURL(request.url);if(!u)return new Response('Unsupported address',{status:400});
  const local=u.origin===SITE,read=request.method==='GET'||request.method==='HEAD';
  if(local&&read){
   const route=gameRoute(u.href);
   if(route){const html=gameHTML.replace('data-game="crossroads"',`${route.attribute}="${route.id}"`);return new Response(request.method==='HEAD'?null:html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});}
   if(u.pathname.startsWith('/play/'))return new Response('This game address is not supported. Return to Games and select a game.',{status:404});
   // API data, clothing and player creations always stay live. Only bundled
   // static engine paths can be read from disk, and only while running a game.
   if(!u.pathname.startsWith('/api/')&&(isPlaying()||isGameLocation(request.referrer))){
    let key;try{key=decodeURIComponent(u.pathname);}catch{return new Response('Bad path',{status:400});}
    if(key.includes('\\')||key.includes('\0')||key.split('/').includes('..'))return new Response('Bad path',{status:400});
    const file=await localFile(key,request);if(file)return file;
    if(/\.(?:m?js|wasm)$/.test(key))return new Response('The bundled game engine needs an app update.',{status:404});
   }
  }
  try{return await remoteFetch(request);}catch{
   if(u.pathname.startsWith('/api/'))return Response.json({error:'Could not reach Epikblox. Check your connection and try again.'},{status:503});
   return new Response('<!doctype html><title>Epikblox</title><body style="font:18px Arial;background:#fff;padding:40px"><h1>Could not connect to Epikblox</h1><p>Check your internet connection, then try again.</p><a href="'+SITE+'/home/">Retry</a></body>',{status:503,headers:{'Content-Type':'text/html; charset=utf-8'}});
  }
 };
}
module.exports={SITE,safeWebURL,gameRoute,isGameLocation,createRouter};
