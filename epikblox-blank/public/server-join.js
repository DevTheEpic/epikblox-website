import {createGameConnection} from './game-connection.js?v=65';

// Queue before launching the engine. The same signed account reconnects to its
// occupied seat, keeping the current game bundle and its later fixes intact.
export function prejoinServer({gameId,serverId,onStatus,onReady,onError,fetcher=fetch,connect=createGameConnection}){
 let socket,closed=false,transferred=false,timer;
 const controller=new AbortController();
 const fail=error=>{if(closed||transferred)return;closed=true;clearTimeout(timer);controller.abort();socket?.close();onError(error instanceof Error?error.message:String(error));};
 (async()=>{
  timer=setTimeout(()=>fail(new Error('The server took too long to respond. Please retry.')),20000);
  const response=await fetcher('/api/multiplayer-ticket?game='+encodeURIComponent(gameId)+'&serverId='+encodeURIComponent(serverId),{method:'POST',credentials:'same-origin',cache:'no-store',signal:controller.signal});
  const ticket=await response.json();
  if(!response.ok)throw new Error(ticket.error||'Please sign in and link Discord in Settings to play.');
  if(closed)return;
  const address=new URL(ticket.server);if(address.protocol!=='wss:')throw new Error('The game server is unavailable.');
  socket=connect(address,{httpOnly:true});
  socket.onopen=()=>socket.send(JSON.stringify({type:'join',version:13,profileVersion:2,token:ticket.token}));
  socket.onmessage=event=>{
   if(closed||transferred)return;
   let message;try{message=JSON.parse(event.data);}catch{return;}
   if(message.type==='queued'){
    clearTimeout(timer);onStatus('Server full. Your place in line: '+message.position+'.');
   }else if(message.type==='welcome'){
    if(message.gameId!==gameId||message.serverId!==serverId||message.version!==13){fail(new Error('The game was updated. Refresh and try again.'));return;}
    clearTimeout(timer);transferred=true;onStatus('Joining the game…');onReady();
   }
  };
  socket.onerror=error=>fail(new Error(error?.message||'Could not connect to the game.'));
  socket.onclose=event=>fail(new Error(event?.reason||'The server closed. Please try again.'));
 })().catch(error=>{if(!closed)fail(error);});
 return {cancel(){if(transferred)return;closed=true;clearTimeout(timer);controller.abort();socket?.close();},get transferred(){return transferred;}};
}

export function showServerJoin({gameId,serverId,href,name,image}){
 const destination=new URL(href,location.origin);
 if(destination.origin!==location.origin||!/^\/play\//.test(destination.pathname)||!/^[-a-f0-9]{36}$/.test(serverId))return;
 destination.searchParams.set('serverId',serverId);
 const dialog=document.createElement('dialog');dialog.className='epik-server-join';dialog.setAttribute('aria-labelledby','server-join-name');
 const picture=document.createElement('img');picture.src=image;picture.alt='';picture.width=400;picture.height=225;
 const title=document.createElement('h2');title.id='server-join-name';title.textContent=name;
 const status=document.createElement('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.textContent='Connecting to the server…';
 const actions=document.createElement('div');actions.className='server-join-actions';
 const retry=document.createElement('button');retry.type='button';retry.textContent='Retry';retry.hidden=true;
 const cancel=document.createElement('button');cancel.type='button';cancel.textContent='Cancel';actions.append(retry,cancel);dialog.append(picture,title,status,actions);document.body.append(dialog);
 let pending;
 const unload=()=>pending?.cancel();
 const close=()=>{pending?.cancel();removeEventListener('pagehide',unload);dialog.close();dialog.remove();};
 function start(){retry.hidden=true;status.textContent='Connecting to the server…';pending=prejoinServer({gameId,serverId,onStatus:text=>status.textContent=text,onReady:()=>location.assign(destination.href),onError:message=>{status.textContent=message;retry.hidden=false;}});}
 cancel.addEventListener('click',close);retry.addEventListener('click',start);dialog.addEventListener('cancel',event=>{event.preventDefault();close();});addEventListener('pagehide',unload,{once:true});dialog.showModal();start();
}
