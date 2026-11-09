import {randomUUID} from 'node:crypto';

export const MAX_ROOM_PLAYERS=20;
export const validServerId=value=>typeof value==='string'&&/^[a-f0-9-]{36}$/.test(value);

// All seat changes are synchronous. A lease is counted before an asynchronous
// account check starts, so simultaneous joins cannot overfill a world.
export function createRoomAdmission({rooms,players,createRoom,send,maxRooms=72,maxQueue=64,now=Date.now,queueTimeout=300000}){
 const leases=new Map(),queues=new Map(),accounts=new Map();
 const gameOf=room=>room.gameId||room.id;
 const queueFor=room=>queues.get(room.id)||[];
 function occupied(room){
  const ids=new Set(room.players.keys());
  for(const entry of leases.values())if(entry.room===room)ids.add(entry.identity.id);
  return ids.size;
 }
 function available(room,id){return room.players.has(id)||occupied(room)<MAX_ROOM_PLAYERS;}
 function error(message,code=1013){return Object.assign(new Error(message),{code});}
 function status(room){
  const queue=queueFor(room);
  queue.forEach((entry,index)=>send(entry.socket,{type:'queued',serverId:room.serverId,position:index+1,waiting:queue.length,maxPlayers:MAX_ROOM_PLAYERS,expiresAt:entry.expiresAt}));
 }
 function remove(entry,reason){
  leases.delete(entry.socket);
  const queue=queues.get(entry.room.id);
  if(queue){const index=queue.indexOf(entry);if(index>=0)queue.splice(index,1);if(!queue.length)queues.delete(entry.room.id);}
  if(accounts.get(entry.identity.id)===entry)accounts.delete(entry.identity.id);
  entry.socket.off?.('close',entry.closed);
  if(reason)entry.reject?.(reason);
 }
 function reserve(entry){leases.set(entry.socket,entry);entry.resolve?.(entry.room);entry.resolve=null;entry.reject=null;}
 function drain(){
  for(const [id,queue] of [...queues]){
   for(const entry of [...queue])if(entry.socket.readyState!==1||now()>=entry.expiresAt||!rooms.has(id))remove(entry,error(!rooms.has(id)?'Server closed. Choose another server.':'Queue expired. Please try again.'));
   while(queue.length&&available(queue[0].room,queue[0].identity.id)){
    const entry=queue.shift();reserve(entry);
   }
   if(!queue.length)queues.delete(id);else status(queue[0].room);
  }
 }
 function claim({identity,socket,template,serverId}){
  if(socket.readyState!==1)return Promise.reject(error('Connection closed.'));
  if(serverId&&!validServerId(serverId))return Promise.reject(error('Invalid server.',1008));
  let room;
  if(serverId){
   room=[...rooms.values()].find(r=>r.serverId===serverId&&!r.build&&gameOf(r)===identity.gameId);
   if(!room)return Promise.reject(error('Server closed. Choose another server.'));
  }else{
   const previous=players.get(identity.id);
   if(previous&&gameOf(previous.room)===identity.gameId)room=previous.room;
   else if(template.build||template.preview)room=template;
   else room=[...rooms.values()].filter(r=>!r.build&&gameOf(r)===identity.gameId&&!queueFor(r).length&&available(r,identity.id)).sort((a,b)=>occupied(b)-occupied(a))[0];
   if(!room){
    if(rooms.size>=maxRooms)return Promise.reject(error('All game servers are busy. Please retry.'));
    const id=identity.gameId+'@'+randomUUID();
    room=createRoom(id,structuredClone(template.sourceMap||template.map),template.sourceScripts,template.nativeScene);
    room.gameId=identity.gameId;room.community=template.community;room.instance=true;room.lastUsed=now();
   }
  }
  const previous=accounts.get(identity.id);
  if(previous){remove(previous,error('Account opened in another game.',4001));previous.socket.close(4001,'Account opened in another game');}
  return new Promise((resolve,reject)=>{
   const entry={identity,socket,room,resolve,reject,expiresAt:now()+queueTimeout};
   entry.closed=()=>{remove(entry,error('Connection closed.'));drain();};
   socket.once('close',entry.closed);accounts.set(identity.id,entry);
   if(available(room,identity.id)&&(room.players.has(identity.id)||!queueFor(room).length)){reserve(entry);return;}
   const queue=queueFor(room);
   if(queue.length>=maxQueue){remove(entry,error('Server queue is full. Choose another server.'));return;}
   queues.set(room.id,queue);queue.push(entry);status(room);
  });
 }
 return {
  claim,drain,
  release(socket){const entry=leases.get(socket)||[...accounts.values()].find(e=>e.socket===socket);if(entry)remove(entry,error('Join cancelled.'));drain();},
  busy(room){return occupied(room)>0||queueFor(room).length>0;},
  snapshot(gameId){return [...rooms.values()].filter(r=>!r.build&&!r.preview&&gameOf(r)===gameId).map(room=>{
   const members=[...room.players.values()].filter(p=>p.socket.readyState===1);
   return {id:room.serverId,gameId,players:members.length,maxPlayers:MAX_ROOM_PLAYERS,reserved:Math.max(0,occupied(room)-members.length),waiting:queueFor(room).length,members:members.filter(p=>Number.isSafeInteger(p.playerId)&&p.playerId>0).map(p=>({playerId:p.playerId,name:p.name}))};
  });},
  close(){for(const entry of [...accounts.values()])remove(entry,error('Server restarting.',1012));}
 };
}
