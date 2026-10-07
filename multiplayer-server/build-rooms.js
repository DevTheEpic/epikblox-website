import {signModerationRequest} from './moderation-auth.js';
import {buildWorldToMap} from '../src/build-model.js';
import {expandTerrainMap} from '../epikblox-blank/public/procedural-terrain.js';

export function replaceBuildPhysics(room,R,Physics,state){
  const map=expandTerrainMap(buildWorldToMap(state.world,{name:state.name,gameId:room.id}));map.tools=[];
  room.map=room.physics.replaceMap(map);
  for(const player of room.players.values()){
    player.actor.revision++;
    player.queue=[];player.lastReceived=0;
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
  function apply(room,state,queried){
    if(state.world&&state.revision>room.buildRevision){
      replaceRoom(room,state);
      room.broadcast({type:'build',world:room.buildWorld,revision:room.buildRevision,name:room.buildName});
    }
    // allowed only describes the sessions in this request, never players who
    // joined (or reconnected) while the request was awaiting the site.
    for(const {player,socket} of queried)if(room.players.get(player.id)===player&&player.socket===socket&&!state.allowed?.includes(player.playerId))removePlayer(player);
  }
  return {
    async join(identity){
      const id=identity.gameId.slice(6);
      const [state]=await lookup([{id,revision:0,players:[identity.playerId]}]);
      if(state?.id!==id||!state.allowed?.includes(identity.playerId)||!state.world)throw Error('Editing access removed');
      let room=rooms.get(identity.gameId);
      if(!room){const map=expandTerrainMap(buildWorldToMap(state.world,{name:state.name,gameId:identity.gameId}));map.tools=[];room=createRoom(identity.gameId,map);room.build=true;room.buildWorld=state.world;room.buildRevision=state.revision;room.buildName=state.name;room.lastUsed=Date.now();}
      else if(state.revision>room.buildRevision){replaceRoom(room,state);room.broadcast({type:'build',world:room.buildWorld,revision:room.buildRevision,name:room.buildName});}
      return room;
    },
    async refresh(){
      if(refreshing)return;const active=[...rooms.values()].filter(room=>room.build&&room.players.size);if(!active.length)return;
      refreshing=true;
      try{
        for(let start=0;start<active.length;start+=8){
          const batch=active.slice(start,start+8);
          try{
            const queried=new Map(batch.map(r=>[r,[...r.players.values()].map(player=>({player,socket:player.socket}))]));
            const states=await lookup(batch.map(r=>({id:r.id.slice(6),revision:r.buildRevision,players:[...new Set(queried.get(r).map(({player})=>player.playerId))]})));
            for(const room of batch){const state=states.find(s=>s.id===room.id.slice(6));if(state)apply(room,state,queried.get(room));}
          }catch{ /* Keep the last valid world during a brief site outage. */ }
        }
      }finally{refreshing=false;}
    }
  };
}
