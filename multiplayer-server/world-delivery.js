// World packets contain part deltas. Keep their newest values when a connection
// is slow, while retaining reliable messages such as chat, joins and combat.
export function mergeWorld(previous,next){
 if(!previous||previous.epoch!==next.epoch)return next;
 const parts=new Map((previous.parts||[]).map(part=>[part.id,part]));
 for(const part of next.parts||[])parts.set(part.id,{...parts.get(part.id),...part});
 return {...previous,...next,parts:[...parts.values()],projectiles:next.projectiles??previous.projectiles};
}
export function createSocketSender({softLimit=65536,hardLimit=2097152}={}){
 const pending=new WeakMap();
 return (socket,message)=>{
  if(socket.readyState!==1)return;
  if(socket.bufferedAmount>hardLimit){socket.close(1013,'Connection too slow');return;}
  const value=typeof message==='string'?JSON.parse(message):message;
  if(value.type==='world'){
   const world=mergeWorld(pending.get(socket),value);
   if(socket.bufferedAmount>softLimit){pending.set(socket,world);return;}
   pending.delete(socket);socket.send(JSON.stringify(world));return;
  }
  if(value.type==='combat'&&value.op==='map-reset')pending.delete(socket);
  socket.send(typeof message==='string'?message:JSON.stringify(value));
 };
}
