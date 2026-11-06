import {showServerJoin} from './server-join.js?v=65';
import {fallbackGameOwner,resolveGameOwner,showGameOwner} from './game-owner76.js?v=76';
const item=document.getElementById('Item'),rating=document.getElementById('game-rating');
if(item&&rating)upgrade().catch(()=>{});
async function upgrade(){
 const response=await fetch('/game-page-2017.html?v=67');if(!response.ok)return;
 const template=document.createElement('template');template.innerHTML=await response.text();
 const page=template.content.querySelector('#game-detail-page');if(!page)return;
 const name=item.querySelector('h1')?.textContent||document.title,art=item.querySelector('.place-art,img'),play=item.querySelector('[data-play-button],.classic-play'),summary=item.querySelector('#Summary'),values=new Map();
 for(const dt of summary?.querySelectorAll('dt')||[])values.set(dt.textContent.trim(),dt.nextElementSibling);
 page.querySelector('.game-name').textContent=name;
 const picture=page.querySelector('.carousel-thumb');picture.src=art?.src||'';picture.alt=name+' game view';
 const creator=page.querySelector('.game-creator .text-name'),author=values.get('Author');
 let initialOwner=fallbackGameOwner();
 if(/^community-\d+$/.test(rating.dataset.game)&&author?.textContent.trim()){
  const profile=/\/users\/([1-9][0-9]*)\/?$/.exec(author.querySelector('a')?.getAttribute('href')||'');
  initialOwner={creator:author.textContent.trim(),creatorId:profile?Number(profile[1]):null};
 }
 const button=page.querySelector('#MultiplayerVisitButton');if(play)button.append(play);
 page.querySelector('.game-description').textContent=values.get('Description')?.textContent||'';
 const stats=page.querySelector('.game-stats-container'),activity=summary?.querySelector('[data-player-count]');
 for(const [label,value] of [['Playing',activity],['Genre',values.get('Category')?.textContent||'All']]){
  const li=document.createElement('li');li.className='game-stat';const title=document.createElement('p');title.className='text-label';title.textContent=label;const content=document.createElement('p');content.className='text-lead';if(value instanceof Node)content.append(value);else content.textContent=value;li.append(title,content);stats.append(li);
 }
 const old=document.getElementById('ItemContainer')||item;
 old.before(page);old.remove();
 showGameOwner(creator,initialOwner,{link:true});
 void resolveGameOwner(rating.dataset.game,initialOwner).then(owner=>{if(creator.isConnected)showGameOwner(creator,owner,{link:true});});

 page.querySelector('.game-buttons-container').append(rating);
 for(const controls of document.querySelectorAll('.classic-controls'))controls.remove();
 const legacyHeading=[...page.parentElement.querySelectorAll('h2')].find(n=>n.textContent.trim()==='How to Play');
 if(legacyHeading){const next=legacyHeading.nextElementSibling;if(next?.tagName==='P')next.remove();legacyHeading.remove();}
 let gameId=rating.dataset.game;
 const list=page.querySelector('#rbx-game-server-item-container'),status=page.querySelector('#server-list-status'),refresh=page.querySelector('.rbx-running-games-refresh');
 const serverSection=page.querySelector('#rbx-running-games');serverSection.hidden=false;
 let running=false,controller,viewKey='',retryAfter=0,capacity;
 async function update(){
  if(running||document.hidden||Date.now()<retryAfter)return;running=true;refresh.disabled=true;controller=new AbortController();
  try{
   if(/^community-\d+$/.test(gameId)){const metadata=await fetch('/api/community-games/'+gameId.slice(10),{signal:controller.signal}).then(r=>r.ok?r.json():null);if(!metadata?.gameId)throw Error('Game unavailable');gameId=metadata.gameId;}
   const response=await fetch('/api/games/servers?game='+encodeURIComponent(gameId),{cache:'no-store',signal:controller.signal});const data=await response.json();if(!response.ok)throw Error(data.error);
   const direct=data.joinMode==='game'&&data.maxPlayers===null;
   if(!Array.isArray(data.servers)||(!direct&&data.maxPlayers!==20))throw Error('Servers are temporarily unavailable.');
   serverSection.hidden=false;
   if(direct&&capacity){capacity.remove();capacity=null;}
   if(!direct&&!capacity){capacity=document.createElement('li');capacity.className='game-stat';capacity.innerHTML='<p class="text-label">Max Players</p><p class="text-lead">20</p>';stats.append(capacity);}
   const key=JSON.stringify(data.servers);status.textContent=data.servers.length?'':'No servers are running. Press Play to start one.';
   if(key!==viewKey){
    const selected=document.activeElement?.dataset.serverId;list.replaceChildren();
    for(const server of data.servers){
     const card=document.createElement('li');card.className='stack-row rbx-game-server-item';
     const info=document.createElement('div');info.className='section-left rbx-game-server-details';
     const count=document.createElement('p');count.className='rbx-game-status';count.textContent=direct?server.players+' '+(server.players===1?'player':'players'):server.players+' of '+server.maxPlayers+' players';info.append(count);
     if(server.reserved||server.waiting){const held=document.createElement('p');held.className='server-waiting';held.textContent=[server.reserved?server.reserved+' reconnecting / joining':'',server.waiting?server.waiting+' waiting':''].filter(Boolean).join(' · ');info.append(held);}
     const join=document.createElement('a');join.className='btn-control-xs rbx-game-server-join';join.dataset.serverId=server.id;
     const destination=new URL(play?.href||'/games',location.origin),playable=/\/(?:play)\//.test(destination.pathname);
     if(playable&&!direct)destination.searchParams.set('serverId',server.id);else destination.searchParams.delete('serverId');join.href=destination.href;
     if(playable&&!direct)join.addEventListener('click',event=>{if(event.button||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();showServerJoin({gameId,serverId:server.id,href:destination.href,name,image:picture.src});});
     join.textContent=playable?(!direct&&(server.players+server.reserved>=20||server.waiting)?'Join Queue':'Join'):'Get the app';info.append(join);
     const members=document.createElement('div');members.className='section-right rbx-game-server-players';
     for(const player of server.members){const link=document.createElement('a');link.href=(location.pathname.startsWith('/new/')?'/new':'')+'/users/'+player.playerId;link.title=player.name;const img=document.createElement('img');img.src='/api/avatar-image?user='+encodeURIComponent(player.name)+'&view=headshot';img.alt=player.name;img.width=48;img.height=48;img.loading='lazy';img.decoding='async';link.append(img);members.append(link);}
     card.append(info,members);list.append(card);
    }
    if(selected)list.querySelector('[data-server-id="'+selected+'"]')?.focus();viewKey=key;
   }
  }catch(error){if(error.name!=='AbortError'){list.replaceChildren();viewKey='';status.textContent='Could not load servers. Try Refresh.';retryAfter=Date.now()+60000;}}
  finally{running=false;refresh.disabled=false;}
 }
 refresh.addEventListener('click',()=>{retryAfter=0;update();});document.addEventListener('visibilitychange',()=>{if(document.hidden)controller?.abort();else update();});
 const timer=setInterval(update,15000);addEventListener('pagehide',()=>{clearInterval(timer);controller?.abort();},{once:true});await update();
}
