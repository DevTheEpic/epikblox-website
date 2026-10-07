import {signModerationRequest} from './moderation-auth.js';
import {buildWorldToMap} from '../src/build-model.js';

export function replaceBuildPhysics(room,R,Physics,state){
  const snapshots=[...room.players.values()].map(player=>({player,p:room.physics.snapshot(player.actor),vy:player.actor.vy,yaw:player.actor.yaw,fly:player.actor.fly,dead:player.actor.dead}));
  const map=buildWorldToMap(state.world,{name:state.name,gameId:room.id});map.tools=[];
  const next=new Physics(R,map);
  room.physics.world.free();Object.assign(room.physics,next);room.map=map;
  for(const {player,p,vy,yaw,fly,dead} of snapshots){
    player.actor=room.physics.add(player.id,p.p);
    room.physics.place(player.actor,p.p,p.q);
    Object.assign(player.actor,{vy,yaw,fly,dead,revision:p.revision+1});
    player.queue=[];player.held={x:0,z:0,j:false};player.lastReceived=0;
  }
  room.buildWorld=state.world;room.buildRevision=state.revision;room.buildName=state.name;
}
export function createBuildRoomSync({origin,secret,rooms,createRoom,replaceRoom,removePlayer,fetchStatus=fetch}){
  let refreshing=false;
  async function lookup(games){
    const body=JSON.stringify({games});
    const response=await fetchStatus(new URL('/api/build/internal/status',origin),{method:'POST',headers:await signModerationRequest(secret,body,'build-status'),body,redirect:'error',signal:AbortSignal.timeout(12000)});
    if(!response.ok)throw Error('Build server unavailable');
    const result=await response.json();if(!Array.isArray(result.games))throw Error('Invalid Build room data');return result.games;
  }
  function apply(room,state){
    if(state.world&&state.revision!==room.buildRevision){
      replaceRoom(room,state);
      room.broadcast({type:'build',world:room.buildWorld,revision:room.buildRevision,name:room.buildName});
    }
    for(const player of [...room.players.values()])if(!state.allowed?.includes(player.playerId))removePlayer(player);
  }
  return {
    async join(identity){
      const id=identity.gameId.slice(6);
      const [state]=await lookup([{id,revision:0,players:[identity.playerId]}]);
      if(state?.id!==id||!state.allowed?.includes(identity.playerId)||!state.world)throw Error('Editing access removed');
      let room=rooms.get(identity.gameId);
      if(!room){const map=buildWorldToMap(state.world,{name:state.name,gameId:identity.gameId});map.tools=[];room=createRoom(identity.gameId,map);room.build=true;room.buildWorld=state.world;room.buildRevision=state.revision;room.buildName=state.name;room.lastUsed=Date.now();}
      else if(state.revision!==room.buildRevision){replaceRoom(room,state);room.broadcast({type:'build',world:room.buildWorld,revision:room.buildRevision,name:room.buildName});}
      return room;
    },
    async refresh(){
      if(refreshing)return;const active=[...rooms.values()].filter(room=>room.build&&room.players.size);if(!active.length)return;
      refreshing=true;
      try{
        for(let start=0;start<active.length;start+=8){
          const batch=active.slice(start,start+8);
          try{
            const states=await lookup(batch.map(r=>({id:r.id.slice(6),revision:r.buildRevision,players:[...new Set([...r.players.values()].map(p=>p.playerId))]})));
            for(const room of batch){const state=states.find(s=>s.id===room.id.slice(6));if(state)apply(room,state);}
          }catch{ /* Keep the last valid world during a brief site outage. */ }
        }
      }finally{refreshing=false;}
    }
  };
}
