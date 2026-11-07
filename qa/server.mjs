import http from 'node:http';
import {createRequire} from 'node:module';
import {patchAvatarPreview75,patchCharacterClient75} from '../src/avatar-view75.js';
import {handleGameOwner} from '../src/game-owner76.js';
import {recentGameCards} from '../src/recent-games78.js';
import {avatarThumbnail} from '../src/avatar-thumbnail.js';
import {configureAvatarWebP} from '../src/avatar-pixels.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import {handleInventory} from '../src/inventory.js';
import {socialPresentation} from '../src/social-presentation.js';
import {transformNewPageHTML} from '../src/new-page-routing.js';
import {memoryDB} from '../tests/helpers/memory-db.js';
const root=process.cwd(),old=path.join(root,'qa/base');
configureAvatarWebP(await WebAssembly.compile(await fs.readFile(createRequire(import.meta.url).resolve('@jsquash/webp/codec/dec/webp_dec.wasm'))));
const user={_id:'qa',playerId:4,username:'Bustus',usernameKey:'bustus',data:{isBetaUser:true,isAlphaUser:true,ownedItems:['cone','cheez-hat','teapot-hat','2026-epikblox-visor'],equippedItems:['cone']}};
const people=Array.from({length:8},(_,i)=>({player:{playerId:i+5,username:'Friend'+(i+1),bodyColors:{},equippedItems:[],face:'Smile'},state:i<2?'playing':i<5?'online':'offline',gameURL:i<2?'/play/test/':null,unreadCount:0}));
const db=memoryDB({users:[user,...people.map(f=>({_id:String(f.player.playerId),...f.player,data:user.data}))],creations:[]});
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.ttf':'font/ttf','.woff':'font/woff','.woff2':'font/woff2','.glb':'model/gltf-binary','.wasm':'application/wasm','.json':'application/json'};
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="280" height="280" viewBox="0 0 280 280"><rect width="280" height="280" fill="#e0e3e5"/><rect x="66" y="150" width="148" height="130" rx="4" fill="#1875b3"/><rect x="88" y="40" width="104" height="113" rx="24" fill="#f5cd30"/><circle cx="117" cy="90" r="6"/><circle cx="163" cy="90" r="6"/><path d="M117 115 Q140 139 163 115" fill="none" stroke="#111" stroke-width="6"/></svg>';
async function respond(req){
 const url=new URL(req.url,'http://localhost'),p=url.pathname;
 if(p==='/qa/shadows')return new Response(await fs.readFile(path.join(root,'qa/shadows.html')),{headers:{'content-type':'text/html'}});
 if(p==='/qa/hud-show')return new Response('<!doctype html><title>Alexa-size HUD check</title><style>body{background:#333;margin:0}iframe{width:960px;height:600px;border:0;display:block;margin:auto}</style><iframe title="Alexa-size HUD" src="/qa/hud"></iframe>',{headers:{'content-type':'text/html'}});
 if(p==='/qa/hud-mobile')return new Response('<!doctype html><title>Mobile HUD check</title><style>body{background:#333;margin:0}iframe{width:390px;height:720px;border:0;display:block;margin:auto}</style><iframe title="Mobile HUD" src="/qa/hud"></iframe>',{headers:{'content-type':'text/html'}});
 if(p==='/qa/hud')return new Response(await fs.readFile(path.join(root,'qa/hud-2017.html')),{headers:{'content-type':'text/html'}});
 if(p==='/api/inventory'||/^\/(?:new\/)?inventory\/?$/.test(p)||/^\/(?:new\/)?users\/\d+\/inventory\/?$/.test(p)){
  const original=new URL(url);original.pathname=p.replace(/^\/new/,'');let r=await handleInventory(new Request(original),{},async()=>user,(_env,fn)=>fn(db));
  if(p.startsWith('/new/')&&r.headers.get('content-type')?.includes('text/html'))r=new Response(transformNewPageHTML(await r.text(),{navbar:await fs.readFile(path.join(old,'new/navbar.html'),'utf8')}),{headers:r.headers});return socialPresentation(new Request(url),r);
 }
 if(p==='/api/me')return Response.json({loggedIn:true,username:user.username,playerId:4,data:user.data,community:{accepted:true,discordLinked:true,canPlay:true}});
 if(p==='/api/social')return Response.json({me:user,friends:people,canChat:true});
 if(p==='/api/friends')return Response.json(url.searchParams.has('playerId')?{relationship:'friends',self:false}:{items:people.map(f=>({player:f.player,relationship:'friends'})),nextCursor:null});
 if(/^\/api\/users\/\d+$/.test(p))return Response.json({player:{...people[0].player,joinedAt:'2026-09-05',badges:[{id:'beta-tester',name:'Beta Tester',image:'/assets/badges/beta-tester.svg',description:'Helped test EpikBlox during beta.'}]},stats:{topics:0,replies:0},recentTopics:[],gameplayStats:{friends:8,kos:0,plays:1,wipeouts:0,score:5}});
 if(p==='/api/avatar-image'&&url.searchParams.get('view')==='headshot')return new Response(svg,{headers:{'content-type':'image/svg+xml'}});
 if(p==='/api/avatar-image'){
  const assets={async fetch(request){const name=new URL(request.url).pathname;for(const dir of [path.join(root,'dist'),old])try{return new Response(await fs.readFile(path.join(dir,name)),{headers:{'Content-Type':types[path.extname(name)]||'application/octet-stream'}});}catch{}return new Response(null,{status:404});}};
  return avatarThumbnail(new Request(url),{profile:{username:user.username,equippedItems:['cone']},items:[],catalog:false},{ASSETS:assets},request=>assets.fetch(request));
 }
 if(p==='/api/policy')return Response.json({accepted:true,canPlay:true,discordLinked:true});
 if(p==='/api/games/recent')return Response.json({games:await recentGameCards(db,['crossroads','doomspire','fencing','midnight-sword-fight','speeding-wall'].map((id,i)=>({_id:id,lastPlayedAt:new Date(Date.now()-i*60000)})))});
 if(p==='/api/community-games')return Response.json({games:[]});
 if(p==='/api/multiplayer-ticket')return Response.json({token:'preview-fixture',server:'wss://preview.invalid/'});
 if(p==='/api/game-transport')return Response.json({id:'q'.repeat(43),messages:[JSON.stringify({type:'queued',serverId:'22345678-1234-1234-1234-123456789012',position:2,maxPlayers:20})]});
 if(p==='/api/games/servers')return Response.json({maxPlayers:20,servers:[]});
 if(p==='/api/games/owner')return handleGameOwner(new Request(url),{},(_env,fn)=>fn(db));
 if(p==='/api/games/ratings')return Response.json({games:{crossroads:{likes:8,dislikes:2,percentage:80}}});
 if(p.startsWith('/api/'))return Response.json({items:[],saved:true,likes:8,dislikes:2,score:80,canVote:true},{status:200});
 if(p==='/qa')return new Response(await fs.readFile(path.join(root,'qa/index.html')),{headers:{'content-type':'text/html'}});
 let file=p;if(/^\/(?:new\/)?users\/\d+\/?$/.test(file))file=file.startsWith('/new')?'/new/users/':'/users/';
 if(!path.extname(file))file=file.replace(/\/$/,'')+'/index.html';
 for(const dir of [path.join(root,'dist'),old])try{
  let bytes=await fs.readFile(path.join(dir,file)),type=types[path.extname(file)]||'application/octet-stream';
  if(p==='/avatar-preview.js')bytes=Buffer.from(patchAvatarPreview75(bytes.toString()));
  if(p==='/pages/character.js'||p==='/new/client/pages/character.js')bytes=Buffer.from(patchCharacterClient75(bytes.toString()));
  if(type==='text/html'){
   let html=bytes.toString();
   if(/^\/new\/(login|signup)\/?$/.test(p))html=html.replaceAll('/EpicBloxLogo.png','/assets/branding/epikblox-monochrome-2015-o.png').replace(/<iframe\b[^>]*class="epik-trailer"[^>]*>[\s\S]*?<\/iframe>/g,'');
   // Preview uses fixtures only; the game engine is deliberately not launched.
   if(p.startsWith('/play/'))html=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replace('</head>','<script type="module" src="/site-icons.js"></script></head>');
   return socialPresentation(new Request(url),new Response(html,{headers:{'content-type':type}}),{multiplayerReady:true});
  }
  return new Response(bytes,{headers:{'content-type':type}});
 }catch{}
 return new Response('Not found',{status:404});
}
http.createServer(async(req,res)=>{try{const r=await respond(req);res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}catch(e){res.writeHead(500);res.end(e.message);}}).listen(Number(process.env.PORT||process.argv[process.argv.indexOf('--port')+1]||3000),'0.0.0.0');
