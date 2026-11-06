const fs=require('node:fs/promises');
const path=require('node:path');
const {createReadStream}=require('node:fs');
const {Readable}=require('node:stream');
const SITE='https://epikblox-website.justusguy421.workers.dev';
const official=new Map([['test','crossroads'],['crossroads','crossroads'],['doomspire','doomspire'],['fencing','fencing'],['midnight-sword-fight','midnight-sword-fight'],['speeding-wall','speeding-wall'],['moon-falling','moon-falling'],['terrian-test','terrian-test'],['teapots-of-doom','teapots-of-doom']]);
function safeWebURL(value){try{const u=new URL(value);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password?u:null;}catch{return null;}}
function gameRoute(url){
 const u=safeWebURL(url);if(!u||u.origin!==SITE)return null;u.pathname=u.pathname.replace(/^\/new(?=\/)/,'');
 const community=/^\/play\/community\/([1-9]\d{0,14})(?:\/[^/]+)?\/?$/.exec(u.pathname);
 if(community)return {attribute:'data-community',id:community[1]};
 const match=/^\/play\/([^/]+)\/?$/.exec(u.pathname),id=match&&official.get(match[1]);
 return id?{attribute:'data-game',id}:null;
}
function isGameLocation(url){const u=safeWebURL(url);return !!u&&u.origin===SITE&&/^\/(?:new\/)?(?:play|build)(?:\/|$)/.test(u.pathname);}
function connectionFailure(request){
 if(new URL(request.url).pathname.startsWith('/api/'))return Response.json({error:'Could not reach Epikblox. Check your connection and try again.'},{status:503});
 const retry=new URL(request.url).href.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 return new Response(request.method==='HEAD'?null:'<!doctype html><meta charset="utf-8"><title>Epikblox</title><body style="font:18px Arial;padding:40px"><h1>Connection interrupted</h1><p>Check your connection, then retry this page. Your account and saved games have not been changed.</p><a href="'+retry+'">Retry</a> · <a href="'+SITE+'/new/games/">Games</a></body>',{status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
}
function createRouter({engineRoot,manifest,gameHTML,remoteFetch,renderCommunity,startupHTML,startupScript,authenticateGame,onMetric=()=>{}}){
 const root=path.resolve(engineRoot),validated=new Map();
 const metric=(name,extra={})=>{try{onMetric({name,...extra});}catch{}};
 async function localFile(key,request){
  const entry=manifest.files[key];if(!entry)return null;
  const filename=path.resolve(root,'.'+key);if(!filename.startsWith(root+path.sep))return new Response('Not found',{status:404});
  const immutable=!/\.(?:html|json)$/i.test(key)&&/^[a-f0-9]{64}$/.test(entry.sha256||'')&&Number.isSafeInteger(entry.size)&&entry.size>=0;
  let metadata=immutable?validated.get(key):null;
  if(!metadata){metric('stat',{key});metadata=fs.stat(filename).then(stat=>{if(!stat.isFile()||(immutable&&stat.size!==entry.size))throw Error('Invalid packaged resource');return stat;});if(immutable)validated.set(key,metadata);}
  let size;try{size=(await metadata).size;}catch{validated.delete(key);return new Response('Not found',{status:404,headers:{'Cache-Control':'no-store'}});}
  let start=0,end=size-1,status=200;
  const headers={'Content-Type':entry.type,'X-Content-Type-Options':'nosniff','Cache-Control':immutable?'private, max-age=0, must-revalidate':'no-store','Accept-Ranges':'bytes'};
  const etag=immutable?'"'+(manifest.engineVersion||'')+'-'+entry.sha256+'"':null;
  if(etag)headers.ETag=etag;
  const conditional=request.headers.get('if-none-match');
  if(etag&&conditional?.split(',').some(value=>value.trim()==='*'||value.trim().replace(/^W\//,'')===etag)){metric('not-modified',{key});return new Response(null,{status:304,headers});}

  const ifRange=request.headers.get('if-range');
  const range=(!ifRange||ifRange===etag)?request.headers.get('range'):null;
  if(range){const m=/^bytes=(\d*)-(\d*)$/.exec(range);if(!m||(!m[1]&&!m[2]))return new Response(null,{status:416,headers:{'Content-Range':`bytes */${size}`}});
   if(!m[1])start=Math.max(0,size-Number(m[2]));else start=Number(m[1]);
   if(m[1]&&m[2])end=Math.min(end,Number(m[2]));
   if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||start>=size)return new Response(null,{status:416,headers:{'Content-Range':`bytes */${size}`}});
   status=206;headers['Content-Range']=`bytes ${start}-${end}/${size}`;
  }
  headers['Content-Length']=String(Math.max(0,end-start+1));
  if(request.method!=='HEAD'&&size)metric('read',{key,bytes:end-start+1});
  return new Response(request.method==='HEAD'||!size?null:Readable.toWeb(createReadStream(filename,{start,end})),{status,headers});
 }
 return async request=>{
  metric('protocol',{method:request.method});
  const u=safeWebURL(request.url);if(!u)return new Response('Unsupported address',{status:400});
  const local=u.origin===SITE,read=request.method==='GET'||request.method==='HEAD';
  if(local&&read){
   if(u.pathname==='/__app/startup'&&startupHTML)return new Response(request.method==='HEAD'?null:startupHTML,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
   if(u.pathname==='/__app/startup.js'&&startupScript)return new Response(request.method==='HEAD'?null:startupScript,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
   // Agreement links must always show the version currently required by the
   // account API, even before the installed app receives its next update.
   if(/^\/(?:terms|privacy)(?:\/(?:index\.html)?)?$/.test(u.pathname)){
    try{return await remoteFetch(request);}catch{return new Response('The current policy could not load. Reconnect and refresh before agreeing.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});}
   }
   if(/^\/download(?:\/(?:index\.html)?)?$/.test(u.pathname))return new Response(null,{status:302,headers:{Location:SITE+'/home/','Cache-Control':'no-store'}});
   if(/^\/new\/build(?:\/|$)/.test(u.pathname)){const target=new URL(u);target.pathname=target.pathname.replace(/^\/new/,'');return new Response(null,{status:302,headers:{Location:target.href}});}
   const route=gameRoute(u.href);
   if(route){try{if(authenticateGame&&!await authenticateGame(request))return new Response(null,{status:302,headers:{Location:SITE+'/new/login/','Cache-Control':'no-store'}});}catch{return connectionFailure(request);}const html=gameHTML.replace('data-game="crossroads"',`${route.attribute}="${route.id}"`);return new Response(request.method==='HEAD'?null:html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});}
   if(u.pathname.startsWith('/play/'))return new Response('This game address is not supported. Return to Games and select a game.',{status:404});
   const onlinePage=(!/\.[A-Za-z0-9]+$/.test(u.pathname)||/\.html$/.test(u.pathname))&&!/^\/build(?:\/|$)/.test(u.pathname);
   if(onlinePage){try{return await remoteFetch(request);}catch{return connectionFailure(request);}}
   // Pages and static resources come from this installed repository snapshot.
   // Account, moderation, creations and multiplayer remain live API requests.
   if(!u.pathname.startsWith('/api/')&&!/^\/download\/.*\.(?:exe|apk|yml|json|bin)$/.test(u.pathname)){
    let key;try{key=decodeURIComponent(u.pathname);}catch{return new Response('Bad path',{status:400});}
    if(key.includes('\\')||key.includes('\0')||key.split('/').includes('..'))return new Response('Bad path',{status:400});
    const community=/^\/games\/(?:community\/)?([1-9]\d{0,14}|[a-f0-9-]{36})(?:\/[^/]+)?\/?$/.exec(key);
    if(community&&renderCommunity){
     try{const data=await remoteFetch(new Request(SITE+'/api/community-games/'+community[1],{headers:request.headers}));
      if(!data.ok)return new Response('Game unavailable.',{status:data.status});
      return new Response(request.method==='HEAD'?null:renderCommunity(await data.json()),{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
     }catch{return new Response('Could not load game details. Please reconnect.',{status:503});}
    }
    if(/^\/users\/[1-9]\d{0,14}\/?$/.test(key))key='/users/';
    if(key==='/')key='/home/';
    const clean=key.replace(/\/$/,'');
    for(const candidate of [key,clean+'/index.html',clean+'.html']){const file=await localFile(candidate,request);if(file)return file;}
    const page=await localFile('/404/index.html',request);
    if(page)return new Response(page.body,{status:404,headers:page.headers});
    return new Response('This page is not included in this app version. Please update Epikblox.',{status:404});
   }
  }
  try{return await remoteFetch(request);}catch{return connectionFailure(request);}
 };
}
module.exports={SITE,safeWebURL,gameRoute,isGameLocation,createRouter};
