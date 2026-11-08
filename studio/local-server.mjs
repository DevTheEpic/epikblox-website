// Dedicated development host. Only the account bootstrap and CLI are local;
// place publication, ticket checks, scripts and game physics use shipped code.
import http from 'node:http';
import {randomBytes, timingSafeEqual} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp, mkdir, rm, stat, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createInterface} from 'node:readline';
import {MongoClient} from 'mongodb';
import {handleBuild} from '../src/build.js';
import {LOCAL_PREVIEW_SEAT,stopPreview} from '../src/place-publications.js';
import {LOCAL_STUDIO_CREATOR,canBuild} from '../src/build-access.js';
import {handleCommunityGames} from '../src/community-games.js';
import {handleMultiplayerTicket} from '../src/multiplayer.js';
import {handleModerationStatus,activeBan} from '../src/moderation.js';
import {handleStatsEvents} from '../src/game-stats.js';
import {handleAvatarImage} from '../src/avatar-image.js';
import {POLICY_VERSION} from '../src/community-policy.js';

const arg=name=>process.argv.slice(2).find(v=>v.startsWith('--'+name+'='))?.slice(name.length+3);
const usage='node studio/local-server.mjs --sqlite=<absolute dedicated file> OR --mongo="mongodb://127.0.0.1:27017/epikblox_studio_local?replicaSet=rs0" [--port=43110] [--runtime="path/to/UserData/Runtime/EpikBlox.exe"] [--avatar-fixture=<extracted test inputs directory>]';
if(process.argv.includes('--help')){console.log(usage);process.exit(0);}
const sqlitePath=arg('sqlite');
const mongoURI=arg('mongo')||(!sqlitePath?process.env.EPIK_STUDIO_MONGODB_URI:undefined);
if(Boolean(sqlitePath)===Boolean(mongoURI))throw Error('Select exactly one local storage mode. '+usage);
if(mongoURI){
  let uri;
  try{uri=new URL(mongoURI);}catch{throw Error('Specify a dedicated local replica-set URI. '+usage);}
  if(uri.protocol!=='mongodb:'||!['127.0.0.1','[::1]'].includes(uri.hostname)||uri.pathname!=='/epikblox_studio_local'||uri.hash||
    [...uri.searchParams.keys()].some(k=>!['replicaSet','authSource'].includes(k)))throw Error('Use one literal loopback MongoDB host and the epikblox_studio_local database.');
}
const port=Number(arg('port')||43110);
if(!Number.isInteger(port)||port<1024||port>65534)throw Error('Choose a port from 1024 to 65534. The next port is used for gameplay.');
const origin='http://127.0.0.1:'+port, roomPort=port+1;
const runtime=arg('runtime')?resolve(arg('runtime')):null;
if(runtime&&!(await stat(runtime)).isFile())throw Error('Runtime executable not found.');
const root=fileURLToPath(new URL('../',import.meta.url)),secret=randomBytes(40).toString('hex');
const mongo=mongoURI?new MongoClient(mongoURI,{directConnection:true,serverSelectionTimeoutMS:5000,connectTimeoutMS:5000}):null;
let localSqlite;
const json=(body,status=200,headers={})=>Response.json(body,{status,headers:{'Cache-Control':'no-store',...headers}});
const sessions=new Map(),accounts=new Map();
const env={MULTIPLAYER_SECRET:secret,MULTIPLAYER_URL:'wss://127.0.0.1:'+roomPort+'/'};
const guestPreviews=new Map();
env[LOCAL_PREVIEW_SEAT]=(preview,player)=>guestPreviews.get(preview)?.playerId===player;
const children=new Set();
let server,game,consoleInput,profileRoot,shutdownPromise;
function shutdown(){
  if(shutdownPromise)return shutdownPromise;
  shutdownPromise=(async()=>{
    consoleInput?.close();process.stdin.pause();process.stdin.unref?.();
    await Promise.allSettled([...children].map(async child=>{
      if(child.exitCode!==null||child.signalCode!==null)return;
      const finished=once(child,'exit');child.kill();
      const timeout=setTimeout(()=>child.kill('SIGKILL'),3000);try{await finished;}finally{clearTimeout(timeout);}
    }));
    if(game&&game.exitCode===null&&game.signalCode===null){
      const finished=once(game,'exit').catch(()=>{});game.kill();
      const timeout=setTimeout(()=>game.kill('SIGKILL'),5000);try{await finished;}finally{clearTimeout(timeout);}
    }
    if(server?.listening){server.closeAllConnections();await new Promise(r=>server.close(r));}
    await localSqlite?.close();await mongo?.close();
    if(profileRoot)await rm(profileRoot,{recursive:true,force:true,maxRetries:3});
  })();return shutdownPromise;
}
process.once('SIGINT',()=>void shutdown());process.once('SIGTERM',()=>void shutdown());

try{
  const avatarFolder=arg('avatar-fixture');
  const outfit=arg('outfit');
  if(outfit && !avatarFolder)throw Error('--outfit requires --avatar-fixture.');
  const replay=avatarFolder?await (await import('./avatar-replay.mjs')).loadAvatarReplay(resolve(avatarFolder),runtime,outfit):null;
  let db;
  if(sqlitePath){
    localSqlite=(await import('./sqlite-store.mjs')).openStudioSqlite(sqlitePath);
    db=localSqlite.db;
  }else{
    await mongo.connect();db=mongo.db('epikblox_studio_local');
    const hello=await db.command({hello:1});
    if(!hello.setName||!hello.isWritablePrimary)throw Error('The MongoDB seed must be a writable replica-set primary.');
  }
  const database=(_env,run)=>run(db);
  const meta=db.collection('localStudio');
  if(!await meta.findOne({_id:'namespace-v1'})){
    if(await db.listCollections().hasNext())throw Error('This database already contains unrelated data. Choose a fresh local replica; this host cannot adopt an existing database.');
    await meta.insertOne({_id:'namespace-v1'});
  }
  for(const [index,name] of ['StudioCreator','StudioGuest'].entries()){
    const user=db.collection('users'),usernameKey=name.toLowerCase();
    await user.updateOne({usernameKey},{$setOnInsert:{username:name,usernameKey,playerId:index+1,data:{},createdAt:new Date(),policyAcceptance:{version:POLICY_VERSION}}},{upsert:true});
    accounts.set(name,{password:randomBytes(12).toString('base64url'),usernameKey});
  }
  const findUser=async(req)=>{
    const token=/(?:^|;\s*)fixture=([a-f0-9]{48})(?:;|$)/.exec(req.headers.get('cookie')||'')?.[1];
    const usernameKey=sessions.get(token);
    if(!usernameKey)return null;
    const user=await db.collection('users').findOne({usernameKey});
    if(user?.username==='StudioCreator')user[LOCAL_STUDIO_CREATOR]=true;
    return user;
  };
  // Only StudioCreator can start a guest process, and only inside this host's
  // dedicated loopback DB. The guest receives a short-lived preview session,
  // never the creator's cookie or the multiplayer signing secret.
  let previewQueue=Promise.resolve();
  function serializePreview(action){
    const result=previewQueue.then(action);
    previewQueue=result.catch(()=>{});
    return result;
  }
  async function releaseGuest(id){
    const guest=guestPreviews.get(id);
    if(!guest)return;
    guestPreviews.delete(id);sessions.delete(guest.token);clearTimeout(guest.expiry);
    if(guest.app && guest.app.exitCode===null && guest.app.signalCode===null){
      const ended=once(guest.app,'exit').catch(()=>{});
      guest.app.kill();
      const kill=setTimeout(()=>guest.app.kill('SIGKILL'),2000);
      try{await ended;}finally{clearTimeout(kill);}
    }
    await rm(guest.profile,{recursive:true,force:true,maxRetries:3}).catch(()=>{});
  }
  async function studioBuild(req,path){
    const preview= /^\/api\/build\/(?:v[23]\/)?games\/([a-f\d-]{36})\/preview$/.exec(path);
    const stop=/^\/api\/build\/previews\/([a-f\d-]{36})\/stop$/.exec(path);
    if(req.method==='POST'&&(preview||stop))return serializePreview(async()=>{
      const owner=await findUser(req);
      const two=preview && (await req.clone().json()).localPlayers===2;
      if(two && (!owner?.[LOCAL_STUDIO_CREATOR] || !runtime || !profileRoot))
        return json({error:'Two players require the signed-in local creator and a running local runtime.'},403);
      const result=await handleBuild(req,env,findUser,database);
      if(!result.ok)return result;
      if(stop){await releaseGuest(stop[1]);return result;}
      for(const [id,seat] of guestPreviews)if(seat.owner===owner.playerId)await releaseGuest(id);
      if(!two)return result;
      const {id,expiresAt}=await result.clone().json();
      try{
        const account=await db.collection('users').findOne({usernameKey:accounts.get('StudioGuest').usernameKey});
        if(!account || activeBan(account))throw Error('Local test peer unavailable.');
        const profile=await mkdtemp(join(profileRoot,'guest-preview-'));
        const token=randomBytes(24).toString('hex');
        const seat={owner:owner.playerId,playerId:account.playerId,token,profile,app:null};
        guestPreviews.set(id,seat);sessions.set(token,account.usernameKey);
        seat.expiry=setTimeout(()=>void releaseGuest(id),Math.max(1,new Date(expiresAt).getTime()-Date.now()));seat.expiry.unref();
        await writeFile(join(profile,'local-peer-once'),token,{flag:'wx',mode:0o600});
        seat.app=launchApp('epikblox://play?game=preview:'+id,profile,['--local-test-peer']);
        seat.app.once('exit',()=>void releaseGuest(id));
        await once(seat.app,'spawn');
      }catch{
        await releaseGuest(id);await stopPreview(db,id,owner.playerId);
        return json({error:'Could not launch the local test player. Verify the --runtime path.'},503);
      }
      return result;
    });
    const result=await handleBuild(req,env,findUser,database);
    if(runtime && req.method==='GET' && /^\/api\/build\/(?:v[23]\/)?games\/[a-f\d-]{36}$/.test(path) && result.ok && (await findUser(req))?.[LOCAL_STUDIO_CREATOR]){
      const doc=await result.json();return json({...doc,localTestPlayers:2},result.status);
    }
    return result;
  }
  async function dispatch(req){
    const url=new URL(req.url),path=url.pathname;
    const cookie=/(?:^|;\s*)fixture=([a-f0-9]{48})(?:;|$)/.exec(req.headers.get('cookie')||'')?.[1];
    const guest=[...guestPreviews].find(([,seat])=>seat.token===cookie);
    if(guest){
      const [id]=guest;
      const readable=req.method==='GET' && (path==='/api/me' || path==='/api/avatar-profile' || path==='/api/build/previews/'+id || replay?.isAsset(req));
      const joinPreview=req.method==='POST' && path==='/api/multiplayer-ticket' && url.searchParams.get('game')==='preview:'+id;
      const session=req.method==='POST' && (path==='/logout' || path==='/api/account/session/persist');
      if(!readable && !joinPreview && !session)return json({error:'Local test session is limited to its preview.'},403);
    }
    if(path==='/login'&&req.method==='POST'){
      if(req.headers.get('Origin')!==origin)return json({error:'Forbidden.'},403);
      const fields=new URLSearchParams(await req.text()),account=accounts.get(fields.get('identifier'));
      const supplied=Buffer.from(fields.get('password')||'');
      if(!account||supplied.length!==account.password.length||!timingSafeEqual(supplied,Buffer.from(account.password)))return json({error:'Enter a local test account and its printed code.'},401);
      const token=randomBytes(24).toString('hex');sessions.set(token,account.usernameKey);
      if(sessions.size>32)sessions.delete(sessions.keys().next().value);
      return new Response(null,{status:303,headers:{Location:'/home','Set-Cookie':'fixture='+token+'; HttpOnly; SameSite=Strict; Path=/'}});
    }
    if(path==='/logout'&&req.method==='POST'){
      if(req.headers.get('Origin')!==origin)return json({error:'Forbidden.'},403);
      const token=/(?:^|;\s*)fixture=([a-f0-9]{48})(?:;|$)/.exec(req.headers.get('cookie')||'')?.[1];
      sessions.delete(token);return json({signedOut:true},200,{'Set-Cookie':'fixture=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'});
    }
    if(path==='/api/local/status'&&req.method==='GET')return json({storage:sqlitePath?'sqlite':'mongodb',local:true});
    if(path==='/api/me'&&req.method==='GET'){
      const user=await findUser(req);return json(user&&!activeBan(user)?{loggedIn:true,username:user.username,playerId:user.playerId,canBuild:canBuild(user),data:user.data}:{loggedIn:false});
    }
    if(path==='/api/account/session/persist'&&req.method==='POST')return await findUser(req)?json({saved:true}):json({error:'Sign in.'},401);
    if(path.startsWith('/api/build/'))return studioBuild(req,path);
    if(path==='/api/community-games'||path.startsWith('/api/community-games/'))return handleCommunityGames(req,env,database);
    if(replay?.isAsset(req)){
      const member=await findUser(req);
      return member&&!activeBan(member)?replay.asset(req):json({error:'Sign in to this local Studio session.'},401);
    }
    if(path==='/api/avatar-profile'){
      const response=await handleAvatarImage(req,env,database);
      if(replay && req.method==='GET' && url.searchParams.get('user')?.toLowerCase()==='studiocreator'){
        const viewer=await findUser(req);
        if(viewer&&!activeBan(viewer))return replay.profile(response);
      }
      return response;
    }
    if(path==='/api/internal/moderation')return handleModerationStatus(req,env,database);
    if(path==='/api/internal/game-stats')return handleStatsEvents(req,env,database);
    if(path==='/api/multiplayer-ticket'){
      const response=await handleMultiplayerTicket(req,env,replay?async r=>replay.ticketUser(await findUser(r)):findUser,database);
      if(!response.ok)return response;
      const ticket=await response.json();
      // The verified native loopback transport accepts plain WS for a local account origin only.
      return json({...ticket,server:'ws://127.0.0.1:'+roomPort+'/'});
    }
    return json({error:'This route is outside the local Studio service.'},404);
  }
  server=http.createServer(async(incoming,outgoing)=>{
    try{
      if(incoming.headers.host!=='127.0.0.1:'+port||!incoming.url?.startsWith('/')||incoming.url.startsWith('//')||
        (incoming.headers.origin&&incoming.headers.origin!==origin))throw Object.assign(Error('Untrusted local request.'),{status:403});
      let length=0;const chunks=[];
      for await(const chunk of incoming){length+=chunk.length;if(length>1500000)throw Object.assign(Error('Request too large.'),{status:413});chunks.push(chunk);}
      const request=new Request(origin+incoming.url,{method:incoming.method,headers:incoming.headers,...(['GET','HEAD'].includes(incoming.method)?{}:{body:Buffer.concat(chunks)})});
      const result=await dispatch(request);
      outgoing.writeHead(result.status,Object.fromEntries(result.headers));outgoing.end(Buffer.from(await result.arrayBuffer()));
    }catch(err){outgoing.writeHead(err.status||500,{'Content-Type':'application/json'});outgoing.end(JSON.stringify({error:err.status?err.message:'Local Studio request failed.'}));if(!err.status)console.error('Local request failed:',err.name);}
  });
  server.requestTimeout=15000;server.headersTimeout=10000;
  server.listen(port,'127.0.0.1');await once(server,'listening');
  // Do not inherit any cloud configuration, database password, or proxy into the game process.
  const osEnv=Object.fromEntries(['PATH','Path','SystemRoot','SYSTEMROOT','WINDIR','SystemDrive','COMSPEC','TEMP','TMP','TMPDIR','LD_LIBRARY_PATH'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
  game=spawn(process.execPath,['server.js'],{cwd:join(root,'multiplayer-server'),env:{...osEnv,EPIK_STUDIO_LOCAL:'1',PORT:String(roomPort),API_ORIGIN:origin,WEBSITE_ORIGIN:origin,PUBLIC_ORIGIN:origin,MULTIPLAYER_SECRET:secret},stdio:['ignore','pipe','inherit']});
  await new Promise((accept,reject)=>{
    let seen='';
    const timer=setTimeout(()=>reject(Error('The local game server did not start.')),20000);
    const stop=()=>{clearTimeout(timer);game.off('exit',failed);game.off('error',failed);game.stdout.off('data',read);};
    const failed=()=>{stop();reject(Error('The local game server exited during startup.'));};
    const read=buf=>{seen=(seen+buf).slice(-2000);if(seen.includes('service is ready')){stop();accept();}};
    game.once('error',failed);game.once('exit',failed);game.stdout.on('data',read);
  });
  game.stdout.resume();game.once('exit',()=>{if(!shutdownPromise){console.error('Local game server stopped.');process.exitCode=1;void shutdown();}});
  console.log('Local Studio is ready at '+origin+'. Storage: '+(sqlitePath?'sqlite (dedicated local file)':'mongodb (epikblox_studio_local)')+'.');
  if(replay)console.log('Verified offline outfit active for StudioCreator ('+(outfit||'full')+').');
  for(const [name,account] of accounts)console.log(name+' sign-in code: '+account.password);
  profileRoot=await mkdtemp(join(tmpdir(),'epikblox-local-'));
  const help='Commands: studio | peer community:<placeId> | peer preview:<uuid> | list | quit';
  console.log(help);
  function launchApp(launch,profile,extra=[]){
    const uiEnv=Object.fromEntries(['HOME','USERPROFILE','DISPLAY','XAUTHORITY','XDG_RUNTIME_DIR','WAYLAND_DISPLAY','DBUS_SESSION_BUS_ADDRESS','LANG','LC_ALL','LC_CTYPE','SYSTEMDRIVE','PROGRAMFILES','PROGRAMFILES(X86)','ProgramData','PROCESSOR_ARCHITECTURE','NUMBER_OF_PROCESSORS','DRI_PRIME','LIBGL_ALWAYS_SOFTWARE'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
    const app=spawn(runtime,[launch,...extra,'--native-pages','--service='+origin,'--data-dir='+profile],{stdio:'inherit',env:{...osEnv,...uiEnv,XDG_CONFIG_HOME:profile,XDG_CACHE_HOME:profile,APPDATA:profile,LOCALAPPDATA:profile,NO_PROXY:'127.0.0.1,localhost',no_proxy:'127.0.0.1,localhost'}});
    children.add(app);app.once('exit',()=>children.delete(app));app.once('error',err=>{children.delete(app);console.error('Could not launch the runtime:',err.code);});
    return app;
  }
  async function command(input){
    const [action,target,...rest]=input.trim().split(/\s+/);
    if(action==='quit'){await shutdown();return;}
    if(action==='list'){
      const list=await db.collection('publishedGames').find({},{projection:{name:1,placeId:1,revision:1}}).sort({placeId:1}).limit(100).toArray();
      for(const game of list)console.log(game.name+'  community:'+game.placeId+':'+game.revision);
      if(!list.length)console.log('No locally published places yet.');return;
    }
    let launch;
    if(action==='studio'&&!target)launch='--studio';
    else if(action==='peer'&&!rest.length&&/^(community:[1-9][0-9]{0,14}(?::[1-9][0-9]{0,14})?|preview:[a-f0-9-]{36})$/.test(target||''))launch='epikblox://play?game='+target;
    else {console.log(help);return;}
    if(!runtime){console.log('Supply --runtime with the path to the native runtime to open a window.');return;}
    const profile=join(profileRoot,action);await mkdir(profile,{recursive:true});
    launchApp(launch,profile);
  }
  consoleInput=createInterface({input:process.stdin});consoleInput.on('line',line=>command(line).catch(err=>console.error('Command failed:',err.message)));
  if(runtime)await command('studio');
}catch(error){await shutdown();console.error(error.message);process.exitCode=1;}
