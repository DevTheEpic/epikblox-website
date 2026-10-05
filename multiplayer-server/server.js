import {createPlayerActivity} from './player-activity.js';
import {createModerationGate} from './moderation-gate.js';
import {verifyModerationRequest} from './moderation-auth.js';
import {takeInput,acknowledgeInput} from './input-timeline.js';
import {materialFor} from './avatar-materials.js';
import {isAdminName} from './admin-access.js';
import {isRexckerName} from './rexcker-access.js';
import {rexckerExtensions,fxSnapshot,triggerPanic} from './rexcker-effects.js';
import {createAdminCommands} from './admin-commands.js';
import {createChatCommands} from './chat-commands.js';
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {createHmac,timingSafeEqual} from 'node:crypto';
import {WebSocketServer,WebSocket} from 'ws';
import R from '@dimforge/rapier3d-compat';
import {Physics,STEP,VERSION} from './physics.js';
import {handleSafeChat} from './safechat.js';
import {handleChat} from './chat.js';
import {emoteStatus,updateEmote} from './emotes.js';
import {createFrameSync,PROFILE_VERSION} from './frame-sync.js';
import {Combat} from './combat.js';
import {TOOL_GRIPS} from './weapon-grips.js';
import {CATALOG_ITEMS} from '../epikblox-blank/public/catalog-items.js';
import {cleanFace} from '../epikblox-blank/public/faces.js';
import {creationIdsOf} from '../epikblox-blank/public/creations.js';

const secret=process.env.MULTIPLAYER_SECRET;
const origin=new URL(process.env.WEBSITE_ORIGIN||
  'https://epikblox-website.justusguy421.workers.dev').origin;

if(!secret||secret.length<32) {
  throw new Error('Set MULTIPLAYER_SECRET to at least 32 characters.');
}

const players=new Map();
const connectionClosures={};
const usedTickets=new Map();
const cooldownScales=new Map();
const RECONNECT_GRACE=30000;
const connectedPlayers=()=>[...players.values()].filter(p=>p.socket.readyState===WebSocket.OPEN);

await R.init();

const rooms=new Map();
for(const [id,file] of [['crossroads','./map.json'],['doomspire','./maps/doomspire.json'],['moon-falling','./maps/moon-falling.json'],['fencing','./maps/fencing.json'],['midnight-sword-fight','./maps/midnight-sword-fight.json'],['speeding-wall','./maps/speeding-wall.json'],['terrian-test','./maps/terrian-test.json'],['teapots-of-doom','./maps/teapots-of-doom.json']]) {
  const map=JSON.parse(await readFile(new URL(file,import.meta.url),'utf8'));
  map.gameId=id;
  const room={id,map,players:new Map()};
  room.physics=new Physics(R,map);
  room.broadcast=(message,except)=>{
    const text=JSON.stringify(message);
    for(const p of room.players.values())if(p!==except)send(p.socket,text);
  };
  room.combat=new Combat(room.physics,room.players,room.broadcast);
  rooms.set(id,room);
}

const parts=[
  'head','torso','leftarm','rightarm','leftleg','rightleg'
];

function verify(token,requirePortable=false) {
  if(typeof token!=='string'||token.length>2400) {
    throw new Error();
  }

  const pieces=token.split('.');
  if(pieces.length!==2)throw new Error();

  const expected=createHmac('sha256',secret)
    .update(pieces[0])
    .digest();

  const actual=Buffer.from(pieces[1],'base64url');

  if(actual.length!==expected.length||
     !timingSafeEqual(actual,expected)) {
    throw new Error();
  }

  const data=JSON.parse(
    Buffer.from(pieces[0],'base64url').toString()
  );

  const now=Math.floor(Date.now()/1000);

  if(data.aud!=='epikblox-test'||
     (requirePortable&&data.portable!==true)||
     !Number.isFinite(data.exp)||
     data.exp<=now||
     data.exp>now+65||
     !Number.isFinite(data.iat)||
     data.iat>now+5||
     typeof data.sub!=='string'||
     !data.sub||
     data.sub.length>100||
     typeof data.name!=='string'||
     !data.name||
     data.name.length>40||
     typeof data.jti!=='string'||
     usedTickets.has(data.jti)||
     !rooms.has(data.gameId||'crossroads')) {
    throw new Error();
  }

  const colors={};

  for(const name of parts) {
    if(!/^#[0-9a-f]{6}$/i.test(data.colors?.[name])) {
      throw new Error();
    }

    colors[name]=data.colors[name];
  }

  usedTickets.set(data.jti,data.exp);

  return {
    id:data.sub,
    playerId:Number.isSafeInteger(data.playerId)?data.playerId:0,
    authVersion:Number.isSafeInteger(data.authVersion)?data.authVersion:0,
    gameId:data.gameId||'crossroads',
    name:data.name,
    material:materialFor(data.name,data.material),
    equippedItems:[...CATALOG_ITEMS.filter(item=>Array.isArray(data.equippedItems)&&data.equippedItems.includes(item.id)).map(item=>item.id),...creationIdsOf(data.equippedItems)],
    face:cleanFace(data.face),
    colors
  };
}

function send(socket,message) {
  if(socket.readyState!==WebSocket.OPEN)return;

  if(socket.bufferedAmount>262144) {
    socket.close(1013,'Connection too slow');
    return;
  }

  socket.send(
    typeof message==='string'?message:JSON.stringify(message)
  );
}

function publicPlayer(player) {
  return {
    id:player.id,
    name:player.name,
    colors:player.colors,
    material:player.material,
    equippedItems:player.equippedItems,
    face:player.face,
    accountPaused:!!player.accountPaused,
    ...player.room.combat.status(player),
    ...emoteStatus(player),
    ...player.room.physics.snapshot(player.actor)
  };
}

const frameSync=createFrameSync({send});
const activity=createPlayerActivity({gameIds:[...rooms.keys()],players,isOpen:socket=>socket.readyState===WebSocket.OPEN});
const moderation=createModerationGate({origin,secret,players,onPause(player,paused){
  player.queue=[];player.held={x:0,z:0,j:false};player.consumedFrame=null;
  player.actor.proxy=paused;player.actor.revision++;
  player.room.physics.input(player.actor,player.held);
  if(paused){player.equipped=0;player.boombox=null;player.grabbed=null;updateEmote(player);}
},onRemove(player,reason){
  frameSync.detach(player,player.socket);
  players.delete(player.id);cooldownScales.delete(player.id);player.room.players.delete(player.id);player.room.physics.remove(player.id);
  player.room.broadcast({type:'leave',id:player.id});
  activity.publish();
  player.socket.close(reason==='banned'?4003:reason==='revoked'?4004:1013,reason==='banned'?'Account banned':reason==='revoked'?'Removed by an administrator':'Account status unavailable');
}});
const adminCommand=createAdminCommands({
  players,
  cooldownScales,
  send,
  isOpen:player=>player.socket.readyState===WebSocket.OPEN&&!player.disconnectedUntil,
  log:console.log
});
const kickPlayer=player=>{
  frameSync.detach(player,player.socket);
  players.delete(player.id);cooldownScales.delete(player.id);player.room.players.delete(player.id);player.room.physics.remove(player.id);
  player.room.broadcast({type:'leave',id:player.id});
  activity.publish();
  player.socket.close(4006,'Kicked by an administrator');
};
const rexckerCommand=createAdminCommands({
  players,
  cooldownScales,
  send,
  isOpen:player=>player.socket.readyState===WebSocket.OPEN&&!player.disconnectedUntil,
  log:console.log,
  allowed:isRexckerName,
  channel:'rexcker',
  extend:rexckerExtensions({remove:kickPlayer})
});
const isOpen=player=>player.socket.readyState===WebSocket.OPEN&&!player.disconnectedUntil;
const chatCommand=createChatCommands({players,isOpen,adminCommand,send});
const server=http.createServer(async(request,response)=>{
  if(request.url==='/activity'&&request.method==='GET'){activity.subscribe(response);return;}
  if(request.url==='/internal/moderation'&&request.method==='POST') {
    try {
      let body='';for await(const chunk of request){body+=chunk.toString();if(body.length>8192)throw new Error();}
      const data=JSON.parse(body);
      if(!await verifyModerationRequest(secret,JSON.stringify(data),new Headers(request.headers),'invalidate')||!Array.isArray(data.ids)||data.ids.length>64)throw new Error();
      moderation.invalidate(data.ids,data.banned===true);response.writeHead(204);response.end();
    }catch{response.writeHead(403);response.end();}
    return;
  }
  const healthy=request.url==='/health';
  // The Cloudflare site owns accounts and pages; Render owns the live world.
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
          accounts:'cloudflare',
          website:origin,
          map:'Crossroads',
          games:[...rooms.values()].map(room=>({id:room.id,name:room.map.name,players:[...room.players.values()].filter(p=>p.socket.readyState===WebSocket.OPEN).length,tools:room.map.tools||[1,2,3,4]})),
          release:'social-v12',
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
  const portable=request.headers['sec-websocket-protocol']?.split(',').map(value=>value.trim()).includes('epikblox-portable-v1');
  if((request.headers.origin!==origin&&!portable)||
     request.url!=='/'||
     wss.clients.size>=64) {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    return;
  }

  wss.handleUpgrade(request,socket,head,connection=>{
    wss.emit('connection',connection,portable);
  });
});

wss.on('connection',(socket,requirePortable)=>{
  let player=null,room=null,physics=null,combat=null,broadcast=null,count=0,period=Date.now(),authenticating=false;
  socket.alive=true;

  const timeout=setTimeout(()=>{
    socket.close(1008,'Authentication required');
  },20000);

  socket.on('pong',()=>{
    socket.alive=true;
  });

  socket.on('error',()=>{});

  socket.on('message',async(raw,binary)=>{
    try {
      const now=Date.now();

      if(now-period>=1000) {
        period=now;
        count=0;
      }

      if(++count>60||binary) {
        socket.close(1008,'Invalid traffic');
        return;
      }

      const data=JSON.parse(raw.toString());

      if(!player) {
        if(authenticating)return;
        if(data.type!=='join')throw new Error();

        if(data.version!==VERSION&&data.version!==8) {
          socket.close(4002,'Refresh the game for the new version');
          return;
        }

        const identity=verify(data.token,requirePortable);
        authenticating=true;
        let rejected;
        try{rejected=await moderation.join(identity);}catch{socket.close(1013,'Account status unavailable');return;}
        if(socket.readyState!==WebSocket.OPEN)return;
        if(rejected){socket.close(rejected==='banned'?4003:4004,rejected==='banned'?'Account banned':'Login ticket revoked');return;}

        room=rooms.get(identity.gameId);
        ({physics,combat,broadcast}=room);
        if(data.version===8&&room.id!=='crossroads'){socket.close(4002,'Refresh the game');return;}
        let previous=players.get(identity.id);
        if(previous&&previous.room!==room) {
          frameSync.detach(previous,previous.socket);
          previous.socket.close(4001,'Account opened in another game');
          previous.room.broadcast({type:'leave',id:previous.id});
          previous.room.players.delete(previous.id);previous.room.physics.remove(previous.id);
          players.delete(previous.id);previous=null;
        }

        if(!previous&&room.players.size>=24) {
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
          player.lastInput=now;player.disconnectedUntil=0;
        } else {
          player={
            ...identity,room,socket,actor:physics.add(identity.id),queue:[],
            held:{x:0,z:0,j:false},lastReceived:0,lastInput:now,disconnectedUntil:0
          };
          combat.add(player);
        }

        player.moderationChecked=Date.now();player.accountPaused=false;player.actor.proxy=false;
        frameSync.register(player);
        if(cooldownScales.has(player.id))player.cooldownScale=cooldownScales.get(player.id);
        players.set(player.id,player);
        room.players.set(player.id,player);
        activity.publish();
        clearTimeout(timeout);

        send(socket,{
          type:'welcome',
          gameId:room.id,
          version:data.version,
          id:player.id,
          admin:isAdminName(player.name),
          rexcker:isRexckerName(player.name),
          fx:fxSnapshot(room),
          sampling:data.profileVersion===PROFILE_VERSION&&frameSync.eligible(player),
          profileVersion:PROFILE_VERSION,
          world:combat.snapshot(),
          players:[...room.players.values()].filter(p=>p.socket.readyState===WebSocket.OPEN).map(publicPlayer)
        });

        broadcast({
          type:'join',
          player:publicPlayer(player)
        },player);

        if(player.name.toLowerCase()==='bustus')triggerPanic(room,broadcast);

        return;
      }

      if(players.get(player.id)!==player||player.socket!==socket)return;

      if(player.accountPaused)return;
      player.lastInput=now;

      if(data.type==='sample'){frameSync.handle(player,data);return;}

      if(data.type==='admin') {
        adminCommand(player,data);
        return;
      }

      if(data.type==='rexcker') {
        rexckerCommand(player,data);
        return;
      }

      if(data.type==='tool') {
        combat.command(player,data);
        return;
      }

      if(data.type==='safechat') {
        handleSafeChat(player,data,broadcast);
        return;
      }

      if(data.type==='chat') {
        if(chatCommand(player,data))return;
        handleChat(player,data,broadcast,message=>send(socket,message));
        return;
      }

      if(data.type!=='input'||
         !Array.isArray(data.frames)||
         data.frames.length<1||
         data.frames.length>6)return;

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

      if(player.queue.length>36) {
        player.queue.length=0;
        player.actor.ack=player.lastReceived;
        player.actor.ackPosition=null;
        player.actor.revision++;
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
      players.delete(id);cooldownScales.delete(id);player.room.players.delete(id);player.room.physics.remove(id);
    }
  }

  while(remaining>=STEP) {
    remaining-=STEP;
    ticks++;
    for(const room of rooms.values()) {
    if(!room.players.size)continue;
    const {physics,combat,broadcast}=room;
    for(const player of room.players.values()) {
      physics.input(player.actor,takeInput(player,Date.now()));
    }

    physics.step();
    for(const player of room.players.values())acknowledgeInput(player);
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

    if(ticks%3===0) {
      broadcast({
        type:'world',
        epoch:combat.epoch,
        clockHour:combat.clockHour(),
        hint:combat.place.hint(),
        parts:physics.parts.snapshot(),
        projectiles:ticks%6===0?[...combat.projectiles.values()].map(p=>combat.projectileState(p)):undefined,
        players:[...room.players.values()].filter(p=>p.socket.readyState===WebSocket.OPEN).map(publicPlayer)
      });
    }
    }
  }
},8);

const activityTimer=setInterval(()=>activity.publish(true),15000);
const moderationTimer=setInterval(()=>moderation.refresh(),5000);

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
  clearInterval(tick);
  clearInterval(heartbeat);
  clearInterval(moderationTimer);
  clearInterval(activityTimer);activity.close();

  for(const socket of wss.clients) {
    socket.close(1012,'Server restarting');
  }

  server.close();
  setTimeout(()=>process.exit(0),5000).unref();
});

server.listen(
  Number(process.env.PORT)||10000,
  '0.0.0.0',
  ()=>console.log('EpikBlox multiplayer rooms service is ready.')
);
