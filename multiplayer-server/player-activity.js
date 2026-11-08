export function createPlayerActivity({gameIds,players,isOpen,now=Date.now}) {
  const subscribers=new Set();let previous='';
  function snapshot(){
    const counts=new Map(gameIds.map(id=>[id,0]));
    for(const player of players.values())if(!player.room.preview&&isOpen(player.socket))counts.set(player.room.gameId||player.room.id,(counts.get(player.room.gameId||player.room.id)||0)+1);
    return {games:[...counts].map(([id,players])=>({id,players})),updatedAt:now()};
  }
  function send(response,data){
    if(response.destroyed||response.writableLength>65536){subscribers.delete(response);response.destroy();return;}
    response.write('data: '+JSON.stringify(data)+'\n\n');
  }
  return {
    snapshot,
    subscribe(response){
      if(subscribers.size>=256){response.writeHead(503);response.end();return;}
      response.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache, no-transform','Connection':'keep-alive','X-Accel-Buffering':'no'});
      response.socket?.setTimeout(0);response.write('retry: 3000\n\n');subscribers.add(response);send(response,snapshot());
      response.on('close',()=>subscribers.delete(response));
    },
    publish(force=false){
      const data=snapshot(),key=JSON.stringify(data.games);if(!force&&key===previous)return;previous=key;
      for(const response of subscribers)send(response,data);
    },
    close(){for(const response of subscribers)response.end();subscribers.clear();}
  };
}
