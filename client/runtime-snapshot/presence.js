import {getSession} from '/site.js?v=build-59';
import {updatePresence} from '/presence-badge.js';
// One bounded heartbeat per visible tab; a closed/crashed tab expires on the server.
const clientId=crypto.randomUUID();let playing=false,timer,pending=false,stopped=false,user;
const send=(closed=false)=>fetch('/api/presence',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({clientId,playing,closed}),keepalive:closed,signal:closed?undefined:AbortSignal.timeout(8000)});
async function refresh(){
 if(pending||stopped||!user?.loggedIn||(document.hidden&&!playing))return;
 pending=true;
 try{
  await send();
  if(document.querySelector('[data-player-presence]')){
   const response=await fetch('/api/presence',{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!response.ok)throw Error();
   const data=await response.json(),states=new Map((data.players||[]).map(p=>[String(p.playerId),p.state]));
   document.querySelectorAll('[data-player-presence]').forEach(badge=>updatePresence(badge,states.get(badge.dataset.playerPresence)));
  }
 }catch{document.querySelectorAll('[data-player-presence]').forEach(badge=>updatePresence(badge,'offline'));}
 finally{pending=false;}
}
addEventListener('epik-game-presence',event=>{playing=event.detail===true;refresh();});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
addEventListener('pagehide',()=>{stopped=true;clearInterval(timer);if(user?.loggedIn)send(true).catch(()=>{});});
addEventListener('pageshow',event=>{if(event.persisted){stopped=false;refresh();timer=setInterval(refresh,30000);}});
getSession().then(value=>{user=value;if(user.loggedIn){refresh();timer=setInterval(refresh,30000);setTimeout(refresh,1500);}}).catch(()=>{});
