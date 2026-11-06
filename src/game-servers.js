import {gameById} from '../epikblox-blank/public/game-definitions.js';

export async function handleGameServers(request,env,fetchServers=fetch){
 const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 if(request.method!=='GET')return reply({error:'Use GET.'},405);
 const gameId=new URL(request.url).searchParams.get('game');
 if(!gameById(gameId)&&!/^community:[1-9][0-9]{0,14}:[1-9][0-9]{0,14}$/.test(gameId||''))return reply({error:'Invalid game.'},400);
 let stage='configuration',upstreamStatus=null;
 const timedFetch=async(url,options)=>{
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
  try{return await fetchServers(url,{...options,signal:controller.signal});}finally{clearTimeout(timer);}
 };
 try{
  const upstream=new URL(env.MULTIPLAYER_URL);
  if(upstream.protocol!=='wss:'||upstream.username||upstream.password)throw Error();
  upstream.protocol='https:';upstream.pathname='/servers';upstream.search='';upstream.searchParams.set('game',gameId);upstream.hash='';
  // Pre-directory backends redirect unknown paths to the website. Never follow
  // that redirect: it is not game data and can redirect back into this Worker.
  stage='directory-fetch';
  const response=await timedFetch(upstream,{headers:{Accept:'application/json'},redirect:'manual'});
  upstreamStatus=response.status;stage='directory-response';
  if([301,302,307,308,404,405,501].includes(response.status)){
   await response.body?.cancel();upstream.pathname='/health';upstream.search='';
   stage='health-fetch';
   const health=await timedFetch(upstream,{headers:{Accept:'application/json'},redirect:'manual'});
   upstreamStatus=health.status;stage='health-response';
   if(!health.ok||!health.headers.get('Content-Type')?.includes('application/json'))throw Error();
   const data=await health.json();
   // Only adapt the known single-room protocol. A malformed modern directory
   // must fail visibly rather than fabricate a healthy empty server list.
   if(data.ok!==true||data.release!=='build-v45'||!Number.isInteger(data.version)||data.version<8||data.version>13||!Array.isArray(data.games)||data.games.length>72)throw Error();
   const matches=data.games.filter(g=>g.id===gameId);if(matches.length>1)throw Error();const game=matches[0];
   if(game&&(!Number.isSafeInteger(game.players)||game.players<0||game.players>256))throw Error();
   return reply({servers:game?.players?[{id:'game:'+gameId,gameId,players:game.players,maxPlayers:null,reserved:0,waiting:0,members:[],joinMode:'game'}]:[],maxPlayers:null,joinMode:'game',updatedAt:Date.now()});
  }
  if(!response.ok||!response.headers.get('Content-Type')?.includes('application/json'))throw Error();
  const data=await response.json();if(!Array.isArray(data.servers)||data.servers.length>72||data.maxPlayers!==20)throw Error();
  const servers=data.servers.map(server=>{
   if(!/^[a-f0-9-]{36}$/.test(server.id)||server.gameId!==gameId||server.maxPlayers!==20||!Number.isInteger(server.players)||server.players<0||server.players>20||!Array.isArray(server.members)||server.members.length>20)throw Error();
   return {id:server.id,gameId,players:server.players,maxPlayers:20,reserved:Math.max(0,Math.min(20,Number(server.reserved)||0)),waiting:Math.max(0,Math.min(64,Number(server.waiting)||0)),members:server.members.filter(p=>Number.isSafeInteger(p.playerId)&&p.playerId>0&&typeof p.name==='string'&&p.name.length<=40).map(p=>({playerId:p.playerId,name:p.name}))};
  });
  return reply({servers,maxPlayers:20,updatedAt:Date.now()});
 }catch{return reply({error:'Servers are temporarily unavailable. Please try again.',stage,upstreamStatus},503);}
}
