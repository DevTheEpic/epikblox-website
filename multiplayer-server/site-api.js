import {Readable,Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {readFile,realpath,stat} from 'node:fs/promises';
import path from 'node:path';
import {isIP} from 'node:net';
import {createRequire} from 'node:module';
import worker from '../src/worker.js';
import {siteAppearanceHTML,siteWordmark} from '../src/site-appearance.js';
import {search125} from '../src/search125.bundle.js';
import {DatabasePool} from '../src/database-pool.js';
import {UI_RESOLVED} from '../src/site-routing.js';
import {SCREEN_EFFECTS93,ScreenEffectStore93} from '../src/screen-effects93.js';
import {TRUSTED_NETWORK_KEY,networkKeyForAddress} from '../src/network-bans.js';
import {configureAvatarWebP} from '../src/avatar-pixels.js';

// Workers compiles this decoder as a Wasm import. Node reads the installed
// production package directly; image decoding never fetches the website.
configureAvatarWebP(await WebAssembly.compile(await readFile(createRequire(import.meta.url).resolve('@jsquash/webp/codec/dec/webp_dec.wasm'))));

const publicRoot=new URL('../epikblox-blank/public/',import.meta.url);
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.jpeg':'image/jpeg','.gif':'image/gif','.glb':'model/gltf-binary','.wasm':'application/wasm','.woff':'font/woff','.woff2':'font/woff2','.ttf':'font/ttf','.mp3':'audio/mpeg','.ogg':'audio/ogg','.wav':'audio/wav'};
const authPath=/^\/(?:new\/)?(?:login|signup|logout)(?:\/|\/index\.html)?$/;
const dynamicPath=/^\/(?:games\/(?:community\/|[1-9][0-9]*)|users\/[1-9][0-9]*|(?:new\/)?assets(?:\/(?:upload|[1-9]\d{0,15}))?\/?$|inventory(?:\/|$)|create(?:\/|$)|admin(?:\/|$)|banned(?:\/|$)|appeals(?:\/|$)|play(?:\/|$))/;
const staticPath=/\.(?:html|js|css|json|svg|png|webp|jpe?g|gif|glb|wasm|woff2?|ttf|mp3|ogg|wav)$/i;
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});

export function createLocalAssets(root=publicRoot){
 let resolvedRoot;
 return {async fetch(request){
  if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405});
  try{
   resolvedRoot??=await realpath(root);
   const pathname=decodeURIComponent(new URL(request.url).pathname);
   if(pathname.includes('\0')||pathname.includes('\\'))return new Response(null,{status:400});
   let target=path.resolve(resolvedRoot,'.'+(pathname===siteWordmark?'/temp/_logo.png':pathname));
   if(target!==resolvedRoot&&!target.startsWith(resolvedRoot+path.sep))return new Response(null,{status:404});
   let info=await stat(target);if(info.isDirectory()){target=path.join(target,'index.html');info=await stat(target);}
   target=await realpath(target);
   if(!target.startsWith(resolvedRoot+path.sep)||!info.isFile()||info.size>32*1024*1024)return new Response(null,{status:404});
   return new Response(request.method==='HEAD'?null:await readFile(target),{headers:{'Content-Type':types[path.extname(target)]||'application/octet-stream','X-Content-Type-Options':'nosniff','Cache-Control':'no-cache'}});
  }catch{return new Response(null,{status:404});}
 }};
}

export function trustedClientAddress(request,env){
 // Render's public edge overwrites CF-Connecting-IP. Do not trust XFF's
 // client-controlled first entry, or these headers on local/non-Render hosts.
 if(env.RENDER==='true'){
  const connecting=request.headers['cf-connecting-ip'];
  const ipv6=request.headers['cf-connecting-ipv6'];
  const raw=typeof connecting==='string'&&/^2[4-5][0-9]\./.test(connecting)?ipv6:connecting;
  return typeof raw==='string'&&isIP(raw)?raw:null;
 }
 const raw=request.socket.remoteAddress;
 return isIP(raw)?raw:null;
}

export function createSiteAPI({origin,env=process.env,useDatabase,assets=createLocalAssets(),dispatch=worker.fetch}={}){
 const address=new URL(origin).origin;
 const mongoURI=env.MONGODB_URI||env.MONGODB_URL||env.MONGO_URL;
 let alarm,pool;
 const state={storage:{async setAlarm(time){clearTimeout(alarm);alarm=setTimeout(()=>pool.alarm().catch(()=>{}),Math.max(1,time-Date.now()));alarm.unref?.();}}};
 const bindings={...env,MONGODB_URI:mongoURI,MULTIPLAYER_URL:env.MULTIPLAYER_URL||address.replace(/^https:/,'wss:').replace(/^http:/,'ws:'),ASSETS:assets,API_BACKEND:undefined,[UI_RESOLVED]:true,[SCREEN_EFFECTS93]:new ScreenEffectStore93()};
 if(!useDatabase){pool=new DatabasePool(bindings,state);useDatabase=callback=>pool.use(callback);}
 bindings.USE_DATABASE=useDatabase;
 const context={waitUntil(task){Promise.resolve(task).catch(()=>console.error('Account background task could not complete.'));}};

 async function fetchAccount(request,networkAddress=null){
  const url=new URL(request.url);
  if(url.origin!==address)return json({error:'Invalid account origin.'},403);
  if(url.pathname==='/api/db-status'){
   if(!mongoURI)return json({connected:false,configured:false},503);
   try{await useDatabase(db=>db.command({ping:1}));return json({connected:true,configured:true});}
   catch{return json({connected:false,configured:true},503);}
  }
  const scoped={...bindings,[TRUSTED_NETWORK_KEY]:await networkKeyForAddress(networkAddress,bindings)};
  if(url.pathname==='/api/search')return search125(request,useDatabase);
  const response=await dispatch(request,scoped,context);
  if(!response.body || !/^text\/html\b/i.test(response.headers.get('content-type')||'') ||
     url.pathname.startsWith('/api/') || url.pathname.startsWith('/client-ui/'))return response;
  const html=await response.text();
  const rendered=siteAppearanceHTML(html);
  const headers=new Headers(response.headers);
  for(const key of ['content-length','content-encoding','etag','last-modified'])headers.delete(key);
  headers.set('Cache-Control','private, no-store');
  return new Response(rendered,{status:response.status,statusText:response.statusText,headers});
 }

 return {
  fetch:fetchAccount,
  configured:Boolean(mongoURI),
  async handle(incoming,outgoing){
   let url;try{url=new URL(incoming.url,address);}catch{outgoing.writeHead(400);outgoing.end();return true;}
   if(url.origin!==address){outgoing.writeHead(400);outgoing.end();return true;}
   if(!(url.pathname==='/api'||url.pathname.startsWith('/api/')||authPath.test(url.pathname)||dynamicPath.test(url.pathname)||staticPath.test(url.pathname)))return false;
   const headers=new Headers();for(const [name,value] of Object.entries(incoming.headers)){if(Array.isArray(value))for(const entry of value)headers.append(name,entry);else if(value!==undefined)headers.set(name,value);}
   for(const name of ['cf-connecting-ip','cf-connecting-ipv6','cf-worker','x-epik-network-key'])headers.delete(name);
   const controller=new AbortController();const abort=()=>controller.abort();incoming.once('aborted',abort);outgoing.once('close',abort);
   let result;
   try{
    let body;
    if(!['GET','HEAD'].includes(incoming.method)){
     const maxBytes=headers.get("content-type")==="application/vnd.epikblox.place-pages+gzip" && /^\/api\/build\/v5\/games\//.test(url.pathname)?48*1024*1024:16*1024*1024;
     let bytes=0;const limited=new Transform({transform(chunk,_encoding,callback){bytes+=chunk.length;callback(bytes>maxBytes?Object.assign(Error('Request too large.'),{status:413}):null,chunk);}});
     incoming.pipe(limited);body=Readable.toWeb(limited);
    }
    const request=new Request(url,{method:incoming.method,headers,signal:controller.signal,...body?{body,duplex:'half'}:{}});
    result=await fetchAccount(request,trustedClientAddress(incoming,env));
   }catch(error){result=json({error:error.status===413?'Request too large.':'The account service is temporarily unavailable. Please retry.'},error.status===413?413:503);}
   try{
    const responseHeaders=Object.fromEntries([...result.headers].filter(([key])=>key!=='set-cookie'));
    const cookies=result.headers.getSetCookie();if(cookies.length)responseHeaders['set-cookie']=cookies;
    outgoing.writeHead(result.status,responseHeaders);
    if(incoming.method==='HEAD'||!result.body)outgoing.end();else await pipeline(Readable.fromWeb(result.body),outgoing);
   }catch{outgoing.destroy();}
   finally{incoming.off('aborted',abort);outgoing.off('close',abort);}
   return true;
  },
  async close(){clearTimeout(alarm);if(pool){await pool.client?.close();pool.client=null;pool.connection=null;}}
 };
}
