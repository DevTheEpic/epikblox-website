import {NativePhysics} from './native-physics.js';
import {createLinuxRoomHost} from './native-host/linux.mjs';
import {createAvatarImages} from './avatar-images.js';
import {createSiteAPI} from './site-api.js';
import {createRoomScripts} from './room-scripts.js';
import {fetchPublishedRoom,fetchPreviewRoom,fetchPreviewAccess} from './published-room.js';
import {buildWorldToMap} from '../src/build-model.js';
import {expandTerrainMap} from '../epikblox-blank/public/procedural-terrain.js';
import {createBuildRoomSync,replaceBuildPhysics} from './build-rooms.js';
import {createTicketVerifier} from './join-tickets.js';
import {createHTTPTransport} from './http-transport.js';
import {createConnectionAdmission} from './connection-admission.js';
import {createRoomAdmission,MAX_ROOM_PLAYERS} from './room-admission.js';
import {randomUUID} from 'node:crypto';
import {createSocketSender} from './world-delivery.js';
import {createTrafficLimit} from './traffic-limit.js';
import {createPlayerActivity} from './player-activity.js';
import {createModerationGate} from './moderation-gate.js';
import {verifyModerationRequest} from './moderation-auth.js';
import {takeInput,acknowledgeInput,catchUpInputs,resetInputTimeline} from './input-timeline.js';
import {materialFor} from './avatar-materials.js';
import {isAdminName} from './admin-access.js';
import {createAdminCommands} from './admin-commands.js';
import {createChatCommands,parseChatCommand} from './chat-commands.js';
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {WebSocketServer,WebSocket} from 'ws';
import R from '@dimforge/rapier3d-compat';
import {STUDIO_UPDATE_PATH,UPDATE_ID,studioUpdate} from './studio-update.js';
import {Physics,STEP,VERSION} from './physics.js';
import {handleSafeChat} from './safechat.js';
import {handleChat} from './chat.js';
import {emoteStatus,updateEmote} from './emotes.js';
import {createFrameSync,PROFILE_VERSION} from './frame-sync.js';
import {SharedStorageStream} from './shared-storage.js';
import {Combat} from './combat.js';
import {TOOL_GRIPS} from './weapon-grips.js';
import {createGameStats} from './game-stats.js';
import {createAdminAudit} from './admin-audit.js';

const localStudio=process.env.EPIK_STUDIO_LOCAL==='1';
const secret=process.env.MULTIPLAYER_SECRET;
const origin=new URL(process.env.WEBSITE_ORIGIN||
  'https://epikblox-website.justusguy421.workers.dev').origin;
// Account requests and server-side game metadata go directly to this service.
// WEBSITE_ORIGIN remains allowed for existing website game clients.
const apiOrigin=new URL(process.env.API_ORIGIN||process.env.RENDER_EXTERNAL_URL||origin).origin;
const allowedOrigins=[...new Set([origin,apiOrigin])];
if(localStudio && (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)||apiOrigin!==origin))
  throw Error('Local Studio requires identical literal loopback account and website origins.');
const siteAPI=localStudio?{configured:false,handle:()=>false,close:()=>Promise.resolve()}:createSiteAPI({origin:apiOrigin});
// Preserve legacy game-service callbacks until the direct database is configured.
const dataOrigin=siteAPI.configured?apiOrigin:origin;

if(!secret||secret.length<32) {
  throw new Error('Set MULTIPLAYER_SECRET to at least 32 characters.');
}

const players=new Map();
const gameStats=createGameStats({origin:dataOrigin,secret});
const adminAudit=createAdminAudit({origin:dataOrigin,secret});
const admission=createConnectionAdmission({players});
const connectionClosures={};
const usedTickets=new Map();
const cooldownScales=new Map();
const RECONNECT_GRACE=30000;
const connectedPlayers=()=>[...players.values()].filter(p=>!p.room.preview&&p.socket.readyState===WebSocket.OPEN);

await R.init();
const linuxHost = process.platform==='linux' && process.env.RENDER==='true' ? await createLinuxRoomHost() : null;
const host = linuxHost || process.env.EPIKBLOX_OPENRBX_HOST;

const rooms=new Map();
for(const [id,file] of [['crossroads','./map.json'],['doomspire','./maps/doomspire.json'],['moon-falling','./maps/moon-falling.json'],['fencing','./maps/fencing.json'],['midnight-sword-fight','./maps/midnight-sword-fight.json'],['speeding-wall','./maps/speeding-wall.json'],['terrian-test','./maps/terrian-test.json'],['teapots-of-doom','./maps/teapots-of-doom.json']]) {
  const map=JSON.parse(await readFile(new URL(file,import.meta.url),'utf8'));
  map.gameId=id;
  createRoom(id,map);
}

function createRoom(id,map,scripts=[],nativeScene=null){
  const sourceMap=structuredClone(map);
  map=expandTerrainMap(map);
  const room={id,gameId:map.gameId||id,serverId:randomUUID(),sourceMap,map,players:new Map()};
  room.nativeScene=nativeScene;
  room.nativeTick=0;
  const supportsNative=!map.terrain && !map.terrainSpec && !id.startsWith('build:');
  if(nativeScene && (!host || !supportsNative))throw Error('This place needs a native Epikblox game server.');
  room.physics=host && supportsNative ? new NativePhysics(R,map,host,nativeScene) : new Physics(R,map);
  if(scripts.length){room.sourceScripts=scripts;room.scripts=createRoomScripts(scripts,room.physics);}
  room.broadcast=(message,except)=>{
    const text=JSON.stringify(message);
    for(const p of room.players.values())if(p!==except)send(p.socket,text);
  };
  room.combat=new Combat(room.physics,room.players,room.broadcast,{onDeath:(player,killer)=>{if(!room.preview)gameStats.recordDeath(player,killer);}});
  if(room.physics.engine==='openrbx-2007'){
    room.physics.onBlast=effect=>room.combat.event('explosion',effect);
    room.physics.onHealth=(a,health,owner)=>{
      const player=room.players.get(a.id);
      if(!player || (player.nativeHealth!==undefined && player.health!==player.nativeHealth))return;
      player.nativeHealth=health;
      if(player.dead || player.accountPaused)return;
      if(health<=0)room.combat.kill(player,owner);
      else player.health=health;
    };
  }
  rooms.set(id,room);
  return room;
}
const roomLoads=new Map();
function retireRoom(room) {
  if(rooms.get(room.id)!==room)return;
  rooms.delete(room.id);
  room.physics.dispose();
  if(!room.preview && !room.community && !room.build && !room.instance) {
    const fresh=createRoom(room.id,room.sourceMap,room.sourceScripts,room.nativeScene);
    fresh.serverId=room.serverId;
  }
}
const previewId=id=>/^preview:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
async function checkPreviewSeat(id,playerId){
  const state=await fetchPreviewAccess(dataOrigin,secret,id,[playerId]);
  if(!state.allowed.includes(playerId))throw Object.assign(Error('Play test access removed.'),{code:4004});
}
async function getPreviewRoom(id,identity){
  // A cached room or a concurrent editor's lookup is never proof of access.
  const existing=rooms.get(id);
  if(existing){
    await checkPreviewSeat(id,identity.playerId);
    if(rooms.get(id)===existing)return existing;
  }
  const state=await fetchPreviewRoom(dataOrigin,secret,id,identity.playerId);
  if(rooms.has(id))return rooms.get(id);
  if(rooms.size+roomLoads.size>=72)throw Error('Game servers are busy.');
  const map=buildWorldToMap(state.world,{name:state.name,gameId:id});
  const room=createRoom(id,map,state.world.scripts,state.world.classicPlace);
  room.preview=true;room.lastUsed=Date.now();room.accessChecked=Date.now();room.expiresAt=Date.parse(state.expiresAt);
  return room;
}
async function getRoom(id,identity){
 if(previewId(id))return getPreviewRoom(id,identity);
 if(/^build:[a-f0-9-]{36}$/.test(id)){
  if(!rooms.has(id)&&rooms.size+roomLoads.size>=72)throw Error('Game unavailable');
  return buildRooms.join(identity);
 }
 if(rooms.has(id))return rooms.get(id);
 if(roomLoads.has(id))return roomLoads.get(id);
 const match=/^community:([1-9][0-9]{0,14}):([1-9][0-9]{0,14})$/.exec(id);
 if(!match||rooms.size+roomLoads.size>=72)throw Error('Game unavailable');
 const pending=(async()=>{
  const data=await fetchPublishedRoom(dataOrigin,secret,id);
  const map=buildWorldToMap(data.world,{name:data.name,gameId:id});
  const room=createRoom(id,map,data.world.scripts,data.world.classicPlace);room.community=true;room.lastUsed=Date.now();return room;
 })().finally(()=>roomLoads.delete(id));roomLoads.set(id,pending);return pending;
}

const verify=createTicketVerifier({secret,usedTickets,hasGame:id=>rooms.has(id)||previewId(id)||/^build:[a-f0-9-]{36}$/.test(id)||/^community:[1-9][0-9]{0,14}:[1-9][0-9]{0,14}$/.test(id)});

const send=createSocketSender();
const roomAdmission=createRoomAdmission({rooms,players,createRoom,send});
function removePlayer(player){
  if(players.get(player.id)!==player)return;
  frameSync.detach(player,player.socket);
  players.delete(player.id);cooldownScales.delete(player.id);
  player.room.players.delete(player.id);player.room.physics.remove(player.id);
  player.room.scripts?.left(player.id);
  if(!player.disconnectedUntil)player.room.broadcast({type:'leave',id:player.id});
}
const removeBuildPlayer=player=>{
  removePlayer(player);player.socket.close(4004,'Editing access removed');activity.publish();
};
const buildRooms=createBuildRoomSync({origin:dataOrigin,secret,rooms,createRoom,replaceRoom:(room,state)=>replaceBuildPhysics(room,R,Physics,state),removePlayer:removeBuildPlayer});

function publicPlayer(player) {
  const actor=player.actor;
  const jointAngles=player.poseRevision===actor.revision && Date.now()<player.poseUntil ? player.visiblePose : actor.jointAngles;
  return {
    id:player.id,
    name:player.name,
    playerId:player.playerId,
    colors:player.colors,
    material:player.material,
    equippedItems:player.equippedItems,
    face:player.face,
    accountPaused:!!player.accountPaused,
    equipSeq:player.equipSeq||0,
    ...(jointAngles?{jointAngles}:{}),
    heldTool:player.dead?null:actor.heldTool||null,
    ...(player.dead && actor.deathPose?{deathPose:actor.deathPose}:{}),
    ...(player.room.build?{editorTool:player.editorTool||'walk'}:{}),
    ...player.room.combat.status(player),
    ...emoteStatus(player),
    ...player.room.physics.snapshot(player.actor)
  };
}

const frameSync=createFrameSync({send});
const activity=createPlayerActivity({gameIds:[...rooms.keys()],players,isOpen:socket=>socket.readyState===WebSocket.OPEN});
const moderation=createModerationGate({origin:dataOrigin,secret,players,onPause(player,paused){
  player.queue=[];player.held={x:0,z:0,j:false};player.consumedFrame=null;
  player.actor.proxy=paused;player.actor.revision++;
  player.room.physics.input(player.actor,player.held);
  if(paused){player.equipped=0;player.boombox=null;player.grabbed=null;updateEmote(player);}
},onRemove(player,reason){
  removePlayer(player);
  activity.publish();
  player.socket.close(reason==='banned'?4003:reason==='revoked'?4004:1013,reason==='banned'?'Account banned':reason==='revoked'?'Removed by an administrator':'Account status unavailable');
}});
const adminCommand=createAdminCommands({
  players,
  cooldownScales,
  send,
  isOpen:player=>!player.room.preview&&player.socket.readyState===WebSocket.OPEN&&!player.disconnectedUntil,
  log:console.log,
  record:event=>adminAudit.record(event)
});
const isOpen=player=>!player.room.preview&&player.socket.readyState===WebSocket.OPEN&&!player.disconnectedUntil;
const chatCommand=createChatCommands({players,isOpen,adminCommand,send});
const httpTransport=createHTTPTransport({origin,allowedOrigins,verifyJoin:(data,repeat)=>verify(data.token,false,false,repeat),connect:socket=>wss.emit('connection',socket,false),capacity:identity=>admission.capacity(identity?.id)});
const avatarImages=createAvatarImages({origin:dataOrigin});
const server=http.createServer(async(request,response)=>{
  if(request.url?.split('?',1)[0]===STUDIO_UPDATE_PATH){
    const result=studioUpdate(new Request(new URL(request.url,origin),{method:request.method==='GET'?'GET':'HEAD'}),'server');
    response.writeHead(result.status,Object.fromEntries(result.headers));response.end(await result.text());return;
  }
  if(localStudio && !['/health','/api/game-transport'].includes(request.url) && !request.url?.startsWith('/servers?')){response.writeHead(404);response.end();return;}
  if(request.url?.startsWith('/avatar-image?'))return avatarImages(request,response);
  if(request.url==='/api/game-transport')return httpTransport.handle(request,response);
  if(request.url==='/activity'&&request.method==='GET'){activity.subscribe(response);return;}
  if(request.url?.startsWith('/servers?')&&request.method==='GET'){
    const gameId=new URL(request.url,origin).searchParams.get('game');
    const valid=/^[a-z][a-z0-9-]{0,40}$/.test(gameId||'')||/^community:[1-9][0-9]{0,14}:[1-9][0-9]{0,14}$/.test(gameId||'');
    response.writeHead(valid?200:400,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    response.end(JSON.stringify(valid?{servers:roomAdmission.snapshot(gameId),maxPlayers:MAX_ROOM_PLAYERS,updatedAt:Date.now()}:{error:'Invalid game.'}));return;
  }
  if(request.url==='/internal/moderation'&&request.method==='POST') {
    try {
      let body='';for await(const chunk of request){body+=chunk.toString();if(body.length>8192)throw new Error();}
      const data=JSON.parse(body);
      if(!await verifyModerationRequest(secret,JSON.stringify(data),new Headers(request.headers),'invalidate')||!Array.isArray(data.ids)||data.ids.length>64)throw new Error();
      moderation.invalidate(data.ids,data.banned===true);response.writeHead(204);response.end();
    }catch{response.writeHead(403);response.end();}
    return;
  }
  if(await siteAPI.handle(request,response))return;
  const healthy=request.url==='/health';
  // The public website remains the destination for ordinary browser navigation.
  if(!healthy&&['GET','HEAD'].includes(request.method)&&!request.url.startsWith('/api/')) {
    const target=new URL(origin);
    let requested;
    try {requested=new URL(request.url,origin);}
    catch {response.writeHead(400);response.end();return;}
    target.pathname=requested.pathname;
    target.search=requested.search;
    response.writeHead(302,{'Location':target.href,'Cache-Control':'no-store'});
    response.end();
    return;
  }

  response.writeHead(healthy?200:404,{
    'Content-Type':'application/json',
    'Cache-Control':'no-store'
  });

  response.end(JSON.stringify(
    healthy
      ? {
          ok:true,
          players:connectedPlayers().length,
          version:VERSION,
          tools:TOOL_GRIPS.length,
          portable:1,
          buildMultiplayer:1,
          accounts:siteAPI.configured?'mongodb':'unconfigured',
          physics:host?'openrbx-2007':'rapier',
          accountAPI:apiOrigin,
          website:origin,
          map:'Crossroads',
          games:activity.snapshot().games,
          servers:[...new Set([...rooms.values()].filter(r=>!r.build&&!r.preview).map(r=>r.gameId))].flatMap(id=>roomAdmission.snapshot(id)),
          roomCapacity:MAX_ROOM_PLAYERS,
          serverBrowser:1,
          release:'beta-rooms-v65',
          revision:process.env.RENDER_GIT_COMMIT||null,
          profileStats:gameStats.diagnostics(),
          connections:{closures:connectionClosures,moderation:moderation.diagnostics}
        }
      : {error:'Not found'}
  ));
});
server.requestTimeout=20000;
server.headersTimeout=15000;
server.keepAliveTimeout=5000;

const wss=new WebSocketServer({
  noServer:true,
  maxPayload:4096,
  perMessageDeflate:false
});

server.on('upgrade',(request,socket,head)=>{
  const protocols=request.headers['sec-websocket-protocol']?.split(',').map(value=>value.trim())||[];
  const portable=protocols.includes('epikblox-portable-v1');
  const ticket=protocols.find(value=>value.startsWith('epikblox-ticket.'))?.slice(16);
  let identity;
  if(ticket){try{identity=verify(ticket,portable,false);}catch{socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');return;}}
  const source=request.socket.remoteAddress||'unknown';
  if((!allowedOrigins.includes(request.headers.origin)&&!portable)||
     request.url!=='/'||
     !admission.canAccept(source,identity?.id)) {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    return;
  }

  wss.handleUpgrade(request,socket,head,connection=>{
    if(!admission.track(connection,source,identity?.id)){connection.close(1013,'Server busy');return;}
    wss.emit('connection',connection,portable);
  });
});

wss.on('connection',(socket,requirePortable)=>{
  let player=null,room=null,physics=null,combat=null,broadcast=null,authenticating=false;
  const traffic=createTrafficLimit();
  socket.alive=true;

  let timeout=setTimeout(()=>{
    socket.close(1008,'Authentication required');
  },15000);

  socket.on('pong',()=>{
    socket.alive=true;
  });

  socket.on('error',()=>{});

  socket.on('message',async(raw,binary)=>{
    try {
      const now=Date.now();

      if(binary||!traffic.allow(Buffer.byteLength(raw),now)) {
        socket.close(1008,'Invalid traffic');
        return;
      }

      const data=JSON.parse(raw.toString());

      if(!player) {
        if(authenticating)return;
        if(data.type!=='join')throw new Error();

        if((data.version!==VERSION&&data.version!==8) || (data.updateId!==undefined && data.updateId!==UPDATE_ID)) {
          socket.close(4002,'Refresh the game for the new version');
          return;
        }

        const identity=verify(data.token,requirePortable);
        if(!admission.reserve(socket,identity.id)){socket.close(1013,'Server full');return;}
        clearTimeout(timeout);timeout=setTimeout(()=>socket.close(1013,'Joining timed out'),45000);
        authenticating=true;
        try{
          let rejected;
          try{rejected=await moderation.join(identity);}catch{socket.close(1013,'Account status unavailable');return;}
          if(socket.readyState!==WebSocket.OPEN)return;
          if(rejected){socket.close(rejected==='banned'?4003:4004,rejected==='banned'?'Account banned':'Login ticket revoked');return;}

          try{
            const template=await getRoom(identity.gameId,identity);
            if(socket.readyState!==WebSocket.OPEN)return;
            clearTimeout(timeout);
            room=await roomAdmission.claim({identity,socket,template,serverId:identity.serverId});
            if(socket.readyState!==WebSocket.OPEN)return;
            timeout=setTimeout(()=>socket.close(1013,'Joining timed out'),45000);
            // A queued player may have been banned, signed out or removed from
            // an editing team while waiting. Revalidate before entering.
            rejected=await moderation.join(identity);
            if(rejected){socket.close(rejected==='banned'?4003:4004,rejected==='banned'?'Account banned':'Login ticket revoked');return;}
            if(room.build)await getRoom(identity.gameId,identity);
            if(room.preview)await checkPreviewSeat(identity.gameId,identity.playerId);
            if(room.physics.open){
              try{await room.physics.open();}
              catch(error){retireRoom(room);throw error;}
            }
          }catch(error){
            if(previewId(identity.gameId)&&[403,404,410].includes(error.status)){socket.close(4004,'Play test ended or access removed');return;}
            socket.close(error.message==='Editing access removed'?4004:error.code||1013,error.message==='Editing access removed'?'Editing access removed':error.code?error.message:'Game unavailable or updated. Refresh and retry.');return;}
          if(socket.readyState!==WebSocket.OPEN)return;
          ({physics,combat,broadcast}=room);
          if(data.version===8&&room.gameId!=='crossroads'){socket.close(4002,'Refresh the game');return;}
          let previous=players.get(identity.id);
          if(previous&&previous.room!==room) {
            removePlayer(previous);
            previous.socket.close(4001,'Account opened in another game');
            previous=null;
          }

          if(!previous&&room.players.size>=MAX_ROOM_PLAYERS) {
            socket.close(1013,'Server full');
            return;
          }

          if(previous) {
            frameSync.detach(previous,previous.socket);
            if(previous.socket!==socket&&previous.socket.readyState===WebSocket.OPEN)previous.socket.close(4001,'Account opened in another game');
            player=previous;
            Object.assign(player,identity);
            player.socket=socket;
            player.queue=[];player.held={x:0,z:0,j:false};
            player.lastReceived=0;player.actor.ack=0;player.actor.ackPosition=null;
            player.lastInput=now;player.disconnectedUntil=0;resetInputTimeline(player,now);
          } else {
            player={
              ...identity,room,socket,actor:physics.add(identity.id,undefined,false,identity),queue:[],
              held:{x:0,z:0,j:false},lastReceived:0,lastInput:now,disconnectedUntil:0
            };
            combat.add(player);
          }

          player.equipSeq=0;player.inputGraceMs=socket.transport==='http'?10000:2500;
          player.poseUntil=0;
          player.storageStream=physics.storage && data.storageVersion===1?new SharedStorageStream(physics.storage):null;
          player.protocolVersion=data.version;player.moderationChecked=Date.now();player.accountPaused=false;player.actor.proxy=false;
          if(!room.preview)frameSync.register(player);
          if(cooldownScales.has(player.id))player.cooldownScale=cooldownScales.get(player.id);
          players.set(player.id,player);
          room.players.set(player.id,player);
          room.scripts?.joined(player.id);
          if(!room.preview)gameStats.recordPlay(player);
          activity.publish();
          clearTimeout(timeout);

          send(socket,{
            type:'welcome',
            physicsEngine:physics.engine||'rapier',
            inputBatchSize:32,
            gameId:room.gameId,
            serverId:room.serverId,
            maxPlayers:MAX_ROOM_PLAYERS,
            version:data.version,
            updateId:UPDATE_ID,
            id:player.id,
            admin:!room.preview&&isAdminName(player.name),
            sampling:data.profileVersion===PROFILE_VERSION&&frameSync.eligible(player),
            profileVersion:PROFILE_VERSION,
            world:combat.snapshot(),
            ...(room.scripts?{clientScripts:room.scripts.clientScripts}:{}),
            ...(room.build?{build:{world:room.buildWorld,revision:room.buildRevision,name:room.buildName}}:{}),
            players:[...room.players.values()].filter(p=>p.socket.readyState===WebSocket.OPEN).map(publicPlayer)
          });

          broadcast({
            type:'join',
            player:publicPlayer(player)
          },player);
        }finally{roomAdmission.release(socket);admission.release(socket);}
        return;
      }

      if(players.get(player.id)!==player||player.socket!==socket)return;

      if(player.accountPaused)return;
      player.lastInput=now;

      if(data.type==='editor-tool'&&room.build){
        if(['move','scale','build','copy','delete','walk'].includes(data.tool))player.editorTool=data.tool;
        return;
      }

      if(data.type==='sample'){frameSync.handle(player,data);return;}

      if(data.type==='admin') {
        if(!room.preview)adminCommand(player,data);
        return;
      }

      if(data.type==='classic-tool'){room.physics.useTool?.(player,data);return;}

      if(data.type==='tool') {
        if(data.op==='equip'&&data.equipSeq!==undefined){
          if(!Number.isSafeInteger(data.equipSeq)||data.equipSeq<=player.equipSeq)return;
          // Acknowledge rejected selections too, so the client restores the
          // authoritative slot when permissions or a cooldown prevent equipping.
          player.equipSeq=data.equipSeq;
        }
        if(!room.build||data.op==='reset')room.combat.command(player,data);
        return;
      }

      if(data.type==='safechat') {
        handleSafeChat(player,data,broadcast);
        return;
      }

      if(data.type==='chat') {
        if(room.preview&&typeof data.text==='string'&&isAdminName(player.name)&&parseChatCommand(data.text.trim())){
          send(socket,{type:'chat-error',message:'Admin commands are unavailable during Studio tests.'});return;
        }
        if(!room.preview&&chatCommand(player,data))return;
        handleChat(player,data,broadcast,message=>send(socket,message));
        return;
      }

      if(data.type!=='input'||
         !Array.isArray(data.frames)||
         data.frames.length<1||
         data.frames.length>32)return;

      if(data.revision!==player.actor.revision&&!(player.protocolVersion===8&&data.revision===undefined))return;
      if(player.inputRevision!==undefined&&player.inputRevision!==player.actor.revision)resetInputTimeline(player);
      for(const frame of data.frames) {
        if(!Number.isSafeInteger(frame.n)||
           frame.n<=player.lastReceived||
           !Number.isFinite(frame.x)||
           !Number.isFinite(frame.z)||
           Math.abs(frame.x)>1.001||
           Math.abs(frame.z)>1.001||
           typeof frame.j!=='boolean') {
          throw new Error();
        }

        player.lastReceived=frame.n;
        player.queue.push(frame);
      }

      if(player.queue.length>900) {
        player.queue.length=0;
        player.actor.ack=player.lastReceived;
        player.actor.ackPosition=null;
        player.actor.revision++;
      }else if(!player.dead && !player.accountPaused && data.pose!==undefined) {
        if(!Array.isArray(data.pose)||data.pose.length!==4||!data.pose.every(v=>Number.isFinite(v)&&Math.abs(v)<=3.142))throw Error('Invalid pose');
        player.visiblePose=data.pose.map(n=>Number(n.toFixed(3)));
        player.poseRevision=data.revision;
        player.poseUntil=Date.now()+500;
      }
    } catch {
      socket.close(1008,'Invalid message or login ticket');
    }
  });

  socket.on('close',(code,reason)=>{
    if(player)frameSync.detach(player,socket);
    const known=['Account status unavailable','Invalid traffic','Authentication required','Invalid message or login ticket','Connection too slow','Account banned','Login ticket revoked','Removed by an administrator','Refresh the game for the new version','Server full','Account opened in another game','Server restarting'];
    const label=code+':'+(known.includes(String(reason))?String(reason):'other');
    connectionClosures[label]=(connectionClosures[label]||0)+1;
    clearTimeout(timeout);

    if(player&&players.get(player.id)===player&&player.socket===socket) {
      if(code===1000||code===1005){
        removePlayer(player);activity.publish();return;
      }
      room.scripts?.left(player.id);
      player.disconnectedUntil=Date.now()+RECONNECT_GRACE;
      player.queue=[];player.held={x:0,z:0,j:false};player.lastInput=0;
      physics.input(player.actor,player.held);
      broadcast({type:'leave',id:player.id});
      activity.publish();
    }
  });
});

let previous=performance.now();
let remaining=0;
let ticks=0;
let event=0;

const tick=setInterval(()=>{
  frameSync.tick();
  const now=performance.now();
  remaining+=Math.min(0.1,(now-previous)/1000);
  previous=now;

  for(const [id,player] of players) {
    if(player.disconnectedUntil&&Date.now()>=player.disconnectedUntil) {
      removePlayer(player);
    }
  }

  while(remaining>=STEP) {
    remaining-=STEP;
    ticks++;
    for(const room of rooms.values()) {
    if(!room.players.size){
      const expired=(room.community||room.build||room.instance)&&Date.now()-room.lastUsed>300000;
      // Empty private simulations never retain a live room slot or a terrain grid.
      const idleHost=room.physics.child && !room.stepping && Date.now()-(room.lastUsed||0)>60000;
      if((room.preview||expired||idleHost)&&!roomAdmission.busy(room)){
        retireRoom(room);
      }
      continue;
    }
    room.lastUsed=Date.now();
    if(room.stepping)continue;
    const {physics}=room;
    for(const player of room.players.values()){
      physics.input(player.actor,takeInput(player,Date.now()));
      if(physics.stepNative && player.nativeHealth!==undefined && player.health!==player.nativeHealth){
        physics.send('HEALTH '+player.actor.nativeId+' '+player.health);
        player.nativeHealth=player.health;
      }
    }
    if(physics.stepNative){
      room.stepping=true;
      Promise.resolve().then(()=>physics.stepNative()).then(()=>{
        finishRoomStep(room,++room.nativeTick);
      }).catch(()=>{
        physics.fail(Error('Native game server disconnected.'));
        for(const p of [...room.players.values()]){
          removePlayer(p);
          p.socket.close(1011,'Native game server disconnected.');
        }
        retireRoom(room);
      }).finally(()=>{room.stepping=false;});
    }else{
      physics.step();
      finishRoomStep(room,ticks);
    }
    }
  }
},8);

function finishRoomStep(room,frame){
    const {physics,combat,broadcast}=room;
    const shared=physics.storage?.changes();
    for(const player of room.players.values()){
      if(player.storageStream && shared && player.socket.readyState===WebSocket.OPEN){
        if(!player.storageStream.enqueue(shared)){
          player.socket.close(1013,'Shared storage updates could not be delivered in time.');
          continue;
        }
        if(player.socket.bufferedAmount<65536){
          const packet=player.storageStream.next();if(packet)send(player.socket,packet);
        }
      }
      acknowledgeInput(player);
      if(!physics.stepNative)catchUpInputs(player,physics,Date.now());
    }
    combat.tick();
    for(const player of room.players.values())updateEmote(player);

    for(const sound of physics.events) {
      if(!['jump','fall'].includes(sound.name))continue;
      broadcast({
        type:'sound',
        id:sound.id,
        name:sound.name,
        event:++event
      });
    }

    if(frame%3===0) {
      broadcast({
        type:'world',
        epoch:combat.epoch,
        clockHour:combat.clockHour(),
        hint:combat.place.hint(),
        parts:physics.parts.snapshot(),
        projectiles:frame%6===0?[...combat.projectiles.values()].map(p=>combat.projectileState(p)):undefined,
        players:[...room.players.values()].filter(p=>p.socket.readyState===WebSocket.OPEN).map(publicPlayer)
      });
    }
}

const activityTimer=setInterval(()=>activity.publish(true),15000);
const roomQueueTimer=setInterval(()=>roomAdmission.drain(),1000);
const moderationTimer=setInterval(()=>moderation.refresh(),5000);
const buildTimer=setInterval(()=>buildRooms.refresh(),1000);
async function refreshPreview(room){
  if(room.checkingAccess||!room.players.size)return;
  room.checkingAccess=true;
  try{
    const seats=[...room.players.values()].map(player=>({player,socket:player.socket}));
    let allowed=[];
    if(room.expiresAt>Date.now()){
      try{
        ({allowed}=await fetchPreviewAccess(dataOrigin,secret,room.id,seats.map(({player})=>player.playerId)));
        room.accessChecked=Date.now();
      }catch(error){
        // Brief backend outages can recover. Never keep a private test open
        // indefinitely after its access can no longer be checked.
        if(![403,404,410].includes(error.status)&&Date.now()-room.accessChecked<60000)return;
      }
    }
    for(const {player,socket} of seats){
      if(players.get(player.id)===player&&player.socket===socket&&!allowed.includes(player.playerId)){
        removePlayer(player);socket.close(4004,'Play test ended');
      }
    }
  }finally{room.checkingAccess=false;}
}
const previewTimer=setInterval(()=>{
  // One slow metadata lookup must not delay revocation in another private room.
  const active=[...rooms.values()].filter(room=>room.preview&&room.players.size);
  void Promise.allSettled(active.map(refreshPreview));
},15000);

const heartbeat=setInterval(()=>{
  for(const socket of wss.clients) {
    if(!socket.alive) {
      socket.terminate();
      continue;
    }

    socket.alive=false;
    socket.ping();
  }

  const now=Math.floor(Date.now()/1000);

  for(const [key,expires] of usedTickets) {
    if(expires<=now)usedTickets.delete(key);
  }
},20000);

process.on('SIGTERM',()=>{
  setTimeout(()=>process.exit(0),15000).unref();
  clearInterval(tick);clearInterval(roomQueueTimer);roomAdmission.close();httpTransport.dispose();
  clearInterval(heartbeat);
  clearInterval(moderationTimer);
  clearInterval(buildTimer);clearInterval(previewTimer);
  clearInterval(activityTimer);activity.close();

  for(const socket of wss.clients) {
    socket.close(1012,'Server restarting');
  }

  for(const room of rooms.values())room.physics.closeHost?.();
  Promise.all([gameStats.close(),adminAudit.close(),siteAPI.close(),linuxHost?.close()]).finally(()=>server.close(()=>process.exit(0)));
});

server.listen(
  Number(process.env.PORT)||10000,
  localStudio||process.env.HOST==='127.0.0.1'?'127.0.0.1':'0.0.0.0',
  ()=>console.log('EpikBlox multiplayer rooms service is ready.')
);
