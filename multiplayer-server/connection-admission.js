// Player slots are reserved only after signature verification. Idle handshakes
// have a separate, bounded budget; a valid ticket can bypass that idle budget.
export function createConnectionAdmission({players,limit=64,pendingLimit=128,pendingPerSource=8}){
  const waiting=new Map(),joining=new Map();
  const reservedIds=()=>new Set([...joining.values()].filter(id=>!players.has(id)));
  function capacity(id){return players.has(id)||reservedIds().has(id)||players.size+reservedIds().size<limit;}
  function canAccept(source,identity){
    const key=identity?'account:'+identity:'network:'+source;
    const same=[...waiting.values()].filter(p=>p.key===key).length;
    if(same>=(identity?4:pendingPerSource))return false;
    return identity?capacity(identity):[...waiting.values()].filter(p=>!p.identity).length<pendingLimit;
  }
  return {
    capacity,canAccept,
    track(socket,source,identity){
      if(!canAccept(source,identity))return false;
      waiting.set(socket,{key:identity?'account:'+identity:'network:'+source,identity});
      socket.once('close',()=>{waiting.delete(socket);joining.delete(socket);});
      return true;
    },
    reserve(socket,id){
      if(waiting.get(socket)?.identity&&waiting.get(socket).identity!==id)return false;
      if(!capacity(id)||[...joining.values()].filter(value=>value===id).length>=4)return false;
      waiting.delete(socket);joining.set(socket,id);return true;
    },
    release(socket){joining.delete(socket);},
    get pending(){return waiting.size;},
    get reserved(){return reservedIds().size;}
  };
}
