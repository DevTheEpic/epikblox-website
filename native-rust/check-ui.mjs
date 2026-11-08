import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {handleMultiplayerTicket} from '../src/multiplayer.js';
import {retiredClient117} from '../src/client-release117.js';
import {handleGameTransport} from '../src/game-transport.js';
import {handleCommunityGames} from '../src/community-games.js';
import {verifyModerationRequest} from '../multiplayer-server/moderation-auth.js';
import {memoryDB} from '../tests/helpers/memory-db.js';
import {handleFriends} from '../src/friends.js';
import {handleCatalog} from '../src/catalog.js';
import {handleInventory} from '../src/inventory.js';
import {handleAccountBio} from '../src/account-bio.js';
import {handlePrivateChat} from '../src/private-chat.js';
import {handlePresence} from '../src/presence.js';
import {handleBuild} from '../src/build.js';
import {avatarThumbnail} from '../src/avatar-thumbnail.js';
import {configureAvatarWebP} from '../src/avatar-pixels.js';
import {createRequire} from 'node:module';
import {deflateSync} from 'node:zlib';
const root=fileURLToPath(new URL('../',import.meta.url));
const siteMode=process.argv[4]==='site';
configureAvatarWebP(await WebAssembly.compile(await fs.readFile(createRequire(import.meta.url).resolve('@jsquash/webp/codec/dec/webp_dec.wasm'))));
const user={_id:'native-ui',playerId:900,username:'NativeUiFixture',usernameKey:'nativeuifixture',createdAt:new Date('2026-10-12'),policyAcceptance:{version:'2026-10-12'},data:{bodyColors:{head:'#f5cd30',torso:'#0d69ac',leftarm:'#f5cd30',rightarm:'#f5cd30',leftleg:'#4b974b',rightleg:'#4b974b'},ownedItems:['2026-epikblox-visor'],equippedItems:['2026-epikblox-visor'],isBetaUser:true,bobux:0,bio:'Native UI verification account.'}};
const shirtId='ab345678-1234-4234-9234-123456789012',pantsId='bc345678-1234-4234-9234-123456789012';
const appearanceItems=[{_id:shirtId,kind:'shirt',name:'Native Fixture Shirt'},{_id:pantsId,kind:'pants',name:'Native Fixture Pants'}];
if(siteMode)user.data.equippedItems.push(shirtId,pantsId);
// Two small, valid clothing atlases make the rendered check exercise actual
// image downloads and clothing layers, rather than accepting a plain body.
function clothingPNG(red,green,blue){
 const width=585,height=559,rows=Buffer.alloc((width*4+1)*height);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const offset=y*(width*4+1)+1+x*4,stripe=y%80<10;
  rows[offset]=stripe?245:red;rows[offset+1]=stripe?245:green;rows[offset+2]=stripe?245:blue;rows[offset+3]=255;
 }
 const crc32=bytes=>{let crc=0xffffffff;for(const byte of bytes){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (crc^0xffffffff)>>>0;};
 const chunk=(kind,data)=>{const type=Buffer.from(kind),size=Buffer.alloc(4),crc=Buffer.alloc(4);size.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(Buffer.concat([type,data])));return Buffer.concat([size,type,data,crc]);};
 const header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=6;
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]);
}
const clothingImages=new Map([[shirtId,clothingPNG(160,38,45)],[pantsId,clothingPNG(35,45,65)]]);
const other={_id:'native-friend',playerId:901,username:'NativeFriend',usernameKey:'nativefriend',createdAt:new Date('2026-10-12'),policyAcceptance:{version:'2026-10-12'},data:{bodyColors:{},equippedItems:[]}};
const buildId='22345678-1234-4234-9234-123456789012';
const buildWorld={version:1,spawn:[0,.04,0],parts:[{id:'baseplate',name:'Baseplate',p:[0,-.5,0],q:[0,0,0,1],s:[128,1,128],shape:1,color:'#73777c',surface:'studs',locked:true},{id:'ui-brick',name:'Brick',p:[0,2,0],q:[0,0,0,1],s:[4,4,2],shape:1,color:'#0d69ac',surface:'studs',locked:false}]};
const db=memoryDB({users:[user,other],counters:[{_id:'build-collaboration-indexes-v2',ready:true},{_id:'published-place-ids-v1',ready:true,value:1001}],publishedGames:[{_id:buildId,id:buildId,placeId:1001,owner:900,creator:user.username,name:'Native Community Fixture',revision:1,world:buildWorld}],privateBuildGames:[{_id:'900:'+buildId,id:buildId,owner:900,creator:user.username,name:'Native UI Map',revision:1,world:buildWorld}],friendships:[{_id:'900:901',members:[900,901],status:'accepted',sender:900,recipient:901}],chatMessages:[],chatThreads:[],chatBlocks:[]});
let backend;const secret=randomBytes(40).toString('hex');
const database=(_env,fn)=>fn(db);const calls=[];const origin=()=>`http://127.0.0.1:${server.address().port}`;const fresh=()=>db.rows.users.find(p=>p.playerId===900);
const assets={async fetch(request){const pathname=new URL(request.url).pathname;for(const folder of ['epikblox-blank/public','client/runtime-snapshot','dist','qa/base']){try{const bytes=await fs.readFile(path.join(root,folder,pathname));return new Response(bytes,{headers:{'Content-Type':pathname.endsWith('.png')?'image/png':pathname.endsWith('.webp')?'image/webp':'application/octet-stream'}});}catch{}}return new Response(null,{status:404});}};
const server=http.createServer(async(req,res)=>{try{
  let body='';for await(const part of req){body+=part;if(body.length>2e6)throw Error('Large request');}
  const url=new URL(req.url,origin()),p=url.pathname;calls.push(req.method+' '+p);let response;
  const signed=req.headers.cookie?.includes('fixture=native-ui');const getUser=async()=>signed?fresh():null;
  const request=new Request(url,{method:req.method,headers:req.headers,...(!['GET','HEAD'].includes(req.method)?{body}: {})});
  if(p==='/login'&&req.method==='POST'){const form=new URLSearchParams(body);assert.equal(form.get('identifier'),'NativeUiFixture');assert.equal(form.get('password'),'fixture-only');if(siteMode)assert.equal(req.headers.origin,origin(),'Login left the app account origin');response=new Response(null,{status:303,headers:{Location:siteMode?'https://epikblox-website.justusguy421.workers.dev/home':'/home','Set-Cookie':'fixture=native-ui; HttpOnly; Path=/'}});}
  else if(p==='/logout'&&req.method==='POST')response=new Response(null,{status:303,headers:{Location:'/login','Set-Cookie':'fixture=; Max-Age=0; HttpOnly; Path=/'}});
  else if(p==='/api/internal/moderation'){assert.ok(await verifyModerationRequest(secret,body,new Headers(req.headers),'status'));response=Response.json({accounts:JSON.parse(body).ids.map(id=>({id,banned:false,version:0}))});}
  else if(p==='/api/multiplayer-ticket'){response=retiredClient117(request,{enabled:true})||await handleMultiplayerTicket(request,{MULTIPLAYER_SECRET:secret,MULTIPLAYER_URL:'wss://epikblox-website.onrender.com'},getUser,database);if(response.ok){const value=await response.json();response=Response.json({...value,server:backend.replace('http://','ws://')+'/'});}}
  else if(p==='/api/game-transport')response=await handleGameTransport(request,{MULTIPLAYER_URL:'wss://epikblox-website.onrender.com'},(_url,options)=>fetch(backend+'/api/game-transport',options));
  else if(p==='/api/me')response=Response.json(signed?{loggedIn:true,username:user.username,playerId:900,canBuild:false,canCreate:true,admin:true,community:{accepted:true,discordLinked:true},data:fresh().data}:{loggedIn:false});
  else if(p==='/api/account/session/persist')response=Response.json(signed?{saved:true}:{error:'Log in.'},{status:signed?200:401});
  else if(p==='/api/friends')response=await handleFriends(request,{},getUser,database);
  else if(['/api/catalog','/api/catalog/buy','/api/avatar/equip'].includes(p))response=await handleCatalog(request,{},getUser,database);
  else if(p==='/api/inventory')response=await handleInventory(request,{},getUser,database);
  else if(p==='/api/account/bio')response=await handleAccountBio(request,{},getUser,database);
  else if(p==='/api/presence')response=await handlePresence(request,{},getUser,database);
  else if(p.startsWith('/api/build/'))response=await handleBuild(request,{MULTIPLAYER_SECRET:secret},getUser,database);
  else if(p==='/api/social'||p.startsWith('/api/chat'))response=await handlePrivateChat(request,{},getUser,database);
  else if(p.startsWith('/api/community-games'))response=await handleCommunityGames(request,{ASSETS:assets},database);
  else if(p==='/api/search')response=Response.json({q:url.searchParams.get('q'),players:[{playerId:901,username:other.username,friends:1}],games:[{key:'crossroads',name:'Crossroads',visits:1}],playersTotal:1,gamesTotal:1,playersPage:1,gamesPage:1});
  else if(p==='/api/create/items')response=Response.json({items:[]});
  else if(p==='/api/admin/me')response=Response.json({username:user.username,owner:true,permissions:['ban','unban','kick','history','faces','creations']});
  else if(p==='/api/admin/summary')response=Response.json({totalUsers:2,activeBans:0,actionsToday:0});
  else if(p==='/api/catalog/creations')response=Response.json({items:[]});
  else if(p==='/api/faces')response=Response.json({faces:[]});
  else if(p.startsWith('/api/users/'))response=Response.json({player:{playerId:900,username:user.username,...fresh().data,badges:[{name:'Beta Tester'}]},gameplayStats:{friends:1,plays:0,kos:0,wipeouts:0}});
  else if(p==='/api/games/recent')response=Response.json({games:['crossroads','doomspire','fencing','terrian-test','moon-falling'].map(id=>({id,gameId:id,name:id,thumbnail:`/assets/places/${id}.png`}))});
  else if(p.endsWith('/rating'))response=Response.json({likes:1,dislikes:0,myVote:0});
  else if(p==='/api/games/servers')response=Response.json({maxPlayers:20,servers:[]});
  else if(p==='/api/account/email')response=Response.json({email:'fixture@example.invalid',verified:true,deliveryAvailable:false});
  else if(p==='/api/avatar-profile')response=Response.json({profile:{username:user.username,face:'Smile',equippedItems:fresh().data.equippedItems,bodyColors:fresh().data.bodyColors},items:appearanceItems});
  else if(p.startsWith('/api/catalog/creations/')&&p.endsWith('/image')&&clothingImages.has(p.split('/')[4]))response=new Response(clothingImages.get(p.split('/')[4]),{headers:{'Content-Type':'image/png'}});
  else if(p==='/api/avatar-image'){
    const person=url.searchParams.get('user')===other.username?other:fresh();const item=url.searchParams.get('item');
    response=await avatarThumbnail(request,{profile:item?{equippedItems:[item]}:{username:person.username,bodyColors:person.data.bodyColors,equippedItems:person.data.equippedItems||[],face:'Smile'},items:[],catalog:!!item},{ASSETS:assets},r=>assets.fetch(r));
  }else if(siteMode&&req.method==='GET'&&!p.startsWith('/api/'))response=Response.json({error:'Live website pages and static files are disabled for this check.'},{status:503});
  else response=Response.json({error:'Unknown fixture request: '+p},{status:404});
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
}catch(error){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:error.message}));console.error(error);}});
server.listen(0,'127.0.0.1');await once(server,'listening');
const reserve=http.createServer();reserve.listen(0,'127.0.0.1');await once(reserve,'listening');const port=reserve.address().port;await new Promise(resolve=>reserve.close(resolve));backend='http://127.0.0.1:'+port;
const game=spawn(process.execPath,['server.js'],{cwd:path.join(root,'multiplayer-server'),env:{...process.env,PORT:String(port),MULTIPLAYER_SECRET:secret,WEBSITE_ORIGIN:origin()+'/',PUBLIC_ORIGIN:'https://epikblox-website.onrender.com',MONGODB_URI:''},stdio:['ignore','pipe','pipe']});let logs='';game.stdout.on('data',c=>logs+=c);game.stderr.on('data',c=>logs+=c);
try{
  for(let attempt=0;!logs.includes('is ready');attempt++){assert.ok(attempt<150,'Game server did not start: '+logs);await delay(100);}

  const executable=process.argv[2];const output=process.argv[3];assert.ok(executable&&output,'Pass the UI-check executable and screenshot folder.');
  if(siteMode){
    await fs.mkdir(output,{recursive:true});
    for(const resume of [false,true]){
      const args=['--service='+origin(),'--site-check='+output,'--data-dir='+path.join(output,'account-data'),...(resume?['--site-check-resume']:[])];
      const diagnostic=path.join(output,'site-error.txt');const child=spawn(executable,args,{stdio:'inherit',env:{...process.env,EPIK_DIAGNOSTIC:diagnostic}});const limit=setTimeout(()=>child.kill('SIGTERM'),130000);const [code]=await once(child,'exit');clearTimeout(limit);if(code!==0){console.error('Interface requests:',JSON.stringify(calls));for(const file of [diagnostic,diagnostic+'.process.txt'])try{console.error(await fs.readFile(file,'utf8'));}catch{}}assert.equal(code,0,'Website/native player handoff failed');await delay(1200);
      if (!resume) {
        const dir=path.join(output,'account-data','Diagnostics');
        const files=(await fs.readdir(dir)).filter(name=>/^Player-\d+\.log$/.test(name));
        let found=false;
        for(const name of files){
          const rows=(await fs.readFile(path.join(dir,name),'utf8')).trim().split(/\r?\n/).map(line=>JSON.parse(line));
          if(rows[0]?.pid!==child.pid)continue;
          found=true;
          if(rows[0].capture_commit){
            const armed=rows.findIndex(row=>row.tag==='capture_relaunch_armed');
            assert(armed>=0,'The first Player did not receive the capture switch from the second launch');
            assert(rows.slice(armed+1).some(row=>row.tag==='paired_capture_started' && row.value===1),
              'The primary Player did not start a pre-join capture for the forwarded game');
          }
        }
        assert(found,'Missing diagnostic log for the original Player');
      }
    }
    assert.equal(calls.filter(c=>c==='POST /login').length,1,'Restart prompted for sign-in again');
    for(const id of [shirtId,pantsId])assert(calls.includes(`GET /api/catalog/creations/${id}/image`),'Native avatar did not request its clothing');
    assert(calls.includes('POST /logout'));assert(calls.filter(c=>c==='POST /api/multiplayer-ticket').length>=2,'External launch did not join through the running app');assert(!calls.includes('POST /api/game-transport'),'Native gameplay used the Cloudflare relay');
    assert(!calls.some(c=>/^GET \/play\//.test(c)),'The app loaded website gameplay instead of the native renderer');
    assert(!calls.some(c=>/^GET \/(?:home|login)(?:$|\?)/.test(c)||/^GET .*\.(?:html|js|css|woff2?)(?:$|\?)/.test(c)),'The bundled interface fetched website pages or scripts');
    for(const file of ['website-pages.png','website-restored.png','native-game-from-website.png','native-game-after-walk.png','native-game-gui-hidden.png','native-game-gui-restored.png'])assert((await fs.stat(path.join(output,file))).size>1000);
    console.log('Bundled website pages loaded with live pages disabled; native gameplay, cookie handoff, restart and logout passed.');
  }else{
  const process_=spawn(executable,[origin(),output],{stdio:'inherit'});const timeout=setTimeout(()=>process_.kill('SIGTERM'),240000);const [code]=await once(process_,'exit');clearTimeout(timeout);assert.equal(code,0,'Native UI checks failed');
  assert.ok(calls.includes('POST /api/catalog/buy'));assert.ok(calls.includes('GET /api/friends'));assert.ok(calls.includes('GET /api/social'));assert.ok(calls.includes('GET /api/inventory'));assert.ok(calls.includes('GET /api/chat'));assert.ok(calls.includes('POST /api/chat/send'));assert.ok(calls.includes('GET /api/search'));console.log('Native UI used the existing friends, catalog, inventory and chat handlers and invoked header search.');
  }
}finally{game.kill();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
