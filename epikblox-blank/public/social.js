const controllerPath='M7 7h10c3 0 5 3 5 8 0 3-2 4-4 2l-2-2H8l-2 2c-2 2-4 1-4-2 0-5 2-8 5-8Zm0 3v2H5v2h2v2h2v-2h2v-2H9v-2Zm9 1a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6Zm3 3a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6Z';
export function startSocial(win=window,fetcher=win.fetch.bind(win)){
 const doc=win.document;if(doc.getElementById('epik-social-dock'))return;
 const prefix=win.location.pathname.startsWith('/new')?'/new':'';
 let me=null,friends=[],byId=new Map(),disposed=false,syncing=false,syncTimer=null,homeList=null,menu=null,menuSource=null;
 const windows=new Map(),contactRows=new Map(),homeCards=new Map();let contactLimit=100,summaryError=false;
 const $=(tag,cls,text)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const button=(text,cls)=>{const b=$('button',cls,text);b.type='button';return b;};
 const unreadBadge=count=>{const n=$('span','social-unread-badge',count>99?'99+':String(count));n.hidden=!count;n.setAttribute('aria-label',count+' unread messages');return n;};
 const pathFor=id=>prefix+'/users/'+id;
 const rank=s=>s==='playing'?0:s==='online'?1:2;
 const messageId=()=>{if(win.crypto.randomUUID)return win.crypto.randomUUID();const bytes=win.crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;const hex=[...bytes].map(b=>b.toString(16).padStart(2,'0')).join('');return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');};
 const sorted=items=>[...items].sort((a,b)=>rank(a.state)-rank(b.state)||a.player.username.localeCompare(b.player.username,'en',{sensitivity:'base'})||a.player.playerId-b.player.playerId);
 async function api(path,body){
  const response=await fetcher(path,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',headers:body===undefined?{}:{'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:win.AbortSignal.timeout(12000)});
  let data;try{data=await response.json();}catch{throw Error('Could not reach chat. Try again.');}
  if(!response.ok){const error=Error(data.error||'Chat could not load. Try again.');error.status=response.status;throw error;}return data;
 }
 function badge(state){const b=$('span','social-presence');paintBadge(b,state);return b;}
 function paintBadge(b,state){
  if(b.dataset.state===state)return;b.dataset.state=state;b.hidden=state==='offline';b.replaceChildren();b.setAttribute('role','img');
  b.setAttribute('aria-label',state==='playing'?'In game':state==='online'?'Online':'Offline');b.title=b.getAttribute('aria-label');
  if(state==='playing'){const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');const path=doc.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',controllerPath);svg.append(path);b.append(svg);}
 }
 function avatar(friend,size=''){
  const p=friend.player,b=button('','social-avatar '+size);b.dataset.friendId=p.playerId;b.setAttribute('aria-label','Options for '+p.username);b.setAttribute('aria-haspopup','menu');b.setAttribute('aria-expanded','false');
  const picture=$('span','social-avatar-picture'),img=$('img');img.alt=p.username+"'s headshot";img.width=100;img.height=100;img.loading='lazy';img.decoding='async';
  const appearance=JSON.stringify([p.bodyColors||{},p.material||'normal',p.equippedItems||[],p.face||'Smile']);
  const portraitURL='/api/avatar-image?user='+encodeURIComponent(p.username)+'&appearance='+encodeURIComponent(appearance)+'&view=headshot';img.src=portraitURL;
  let portraitAttempts=0;img.addEventListener('error',()=>{if(portraitAttempts++<3){win.setTimeout(()=>{if(img.isConnected&&!disposed)img.src=portraitURL+'&imageRetry='+portraitAttempts;},1500*portraitAttempts);return;}img.hidden=true;picture.classList.add('social-avatar-unavailable');picture.textContent=p.username[0].toUpperCase();});
  picture.append(img);b.append(picture,badge(friend.state));return b;
 }
 function installLogoFilter(){
  if(doc.getElementById('epik-logo-yellow'))return;
  const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('aria-hidden','true');svg.classList.add('social-logo-filter');
  const defs=doc.createElementNS(svg.namespaceURI,'defs'),filter=doc.createElementNS(svg.namespaceURI,'filter');filter.id='epik-logo-yellow';filter.setAttribute('color-interpolation-filters','sRGB');
  const matrix=doc.createElementNS(svg.namespaceURI,'feColorMatrix');matrix.setAttribute('type','matrix');matrix.setAttribute('values','1 0 0 0 0  0 0.84 0 0 0  0 0 0.05 0 0  0 0 0 1 0');filter.append(matrix);defs.append(filter);svg.append(defs);doc.body.append(svg);
 }
 installLogoFilter();
 const dock=$('aside','social-dock');dock.id='epik-social-dock';dock.setAttribute('aria-label','Private chat');dock.hidden=true;
 const chatWindows=$('div','social-windows'),tray=$('section','social-tray'),trayToggle=button('Chat','social-tray-toggle');trayToggle.setAttribute('aria-expanded','false');trayToggle.setAttribute('aria-controls','social-contacts');
 const trayBody=$('div','social-tray-body');trayBody.id='social-contacts';trayBody.hidden=true;
 const search=$('input','social-search');search.type='search';search.placeholder='Find a friend';search.setAttribute('aria-label','Find a friend to chat with');
 const contacts=$('div','social-contacts'),contactStatus=$('p','social-contact-status');contactStatus.setAttribute('role','status');
 const more=button('Show more friends','social-show-more');more.hidden=true;more.onclick=()=>{contactLimit+=100;renderContacts();};
 trayBody.append(search,contacts,contactStatus,more);tray.append(trayToggle,trayBody);dock.append(chatWindows,tray);doc.body.append(dock);
 search.addEventListener('input',()=>{contactLimit=100;renderContacts();});
 trayToggle.onclick=()=>{const open=trayBody.hidden;trayBody.hidden=!open;trayToggle.setAttribute('aria-expanded',String(open));if(open){renderContacts();search.focus();void sync();}saveWindows();};
 function saveWindows(){try{if(me)win.sessionStorage.setItem('epik.privateChat.'+me.playerId,JSON.stringify({open:!trayBody.hidden,windows:[...windows].map(([id,w])=>({id,minimized:w.minimized}))}));}catch{}}
 function renderContacts(){
  const list=friends.filter(f=>f.player.username.toLowerCase().includes(search.value.trim().toLowerCase())),shown=list.slice(0,contactLimit),wanted=new Set(shown.map(f=>f.player.playerId));
  for(const [id,row] of contactRows)if(!wanted.has(id)){row.remove();contactRows.delete(id);}
  for(const friend of shown){
   const id=friend.player.playerId;let row=contactRows.get(id);
   if(!row){row=$('div','social-contact');row.append(avatar(friend,'social-avatar-small'));const open=button('','social-contact-open');open.append($('strong','social-contact-name',friend.player.username),$('span','social-contact-state'));open.onclick=()=>openChat(id);row.append(open,unreadBadge(friend.unreadCount||0));contactRows.set(id,row);}
   row.classList.toggle('social-unread',friend.unread);row.querySelector('.social-contact-state').textContent=friend.blocked?'Chat blocked':friend.state==='playing'?'In game':friend.state==='online'?'Online':'Offline';
   row.querySelector('.social-contact-open').setAttribute('aria-label','Chat with '+friend.player.username+(friend.unread?', unread messages':''));paintBadge(row.querySelector('.social-presence'),friend.state);
   const count=row.querySelector('.social-unread-badge');count.textContent=friend.unreadCount>99?'99+':String(friend.unreadCount||0);count.hidden=!friend.unreadCount;count.setAttribute('aria-label',(friend.unreadCount||0)+' unread messages');
   contacts.append(row);
  }
  more.hidden=list.length<=contactLimit;contactStatus.textContent=summaryError?'Friends could not refresh. Retrying…':!list.length?(friends.length?'No friends match your search.':'Add a friend to start chatting.'):'Messages are filtered.';
  const unread=friends.reduce((sum,f)=>sum+(f.unreadCount||0),0);trayToggle.replaceChildren(doc.createTextNode('Chat'),unreadBadge(unread));trayToggle.classList.toggle('social-has-unread',unread>0);
  for(const [id,w] of windows){const count=byId.get(id)?.unreadCount||0;w.count.textContent=count>99?'99+':String(count);w.count.hidden=!count;w.count.setAttribute('aria-label',count+' unread messages');}
 }
 function renderHome(){
  const original=doc.getElementById('new-friends');if(!original)return;
  if(!homeList){homeList=$('ul','friend-list social-home-friends');homeList.id='social-home-friends';homeList.setAttribute('aria-label','Friends, in-game first, then online, then offline');original.after(homeList);original.hidden=true;original.style.display='none';}
  const chosen=friends.slice(0,8),wanted=new Set(chosen.map(f=>f.player.playerId));
  for(const [id,card] of homeCards)if(!wanted.has(id)){card.remove();homeCards.delete(id);}
  for(const empty of homeList.querySelectorAll('.social-empty'))empty.remove();
  if(!chosen.length)homeList.append($('li','social-empty','Add friends to see them here.'));
  chosen.forEach(friend=>{
   const id=friend.player.playerId;let card=homeCards.get(id);
   if(!card){card=$('li','social-home-friend');card.dataset.friendId=id;const name=$('a','social-friend-name',friend.player.username);name.href=pathFor(id);card.append(avatar(friend),name);homeCards.set(id,card);}
   paintBadge(card.querySelector('.social-presence'),friend.state);homeList.append(card);
  });
 }
 function enhanceFriendPage(){
  const list=doc.getElementById('friends-list');if(!list)return;
  const cards=[...list.querySelectorAll(':scope > [data-person-card],:scope > .friend-card')];
  const entries=cards.map(card=>{const a=card.querySelector('a[href*="/users/"]'),id=Number(a?.getAttribute('href').match(/\/users\/(\d+)/)?.[1]);if(byId.has(id)&&a){a.dataset.friendId=id;a.setAttribute('aria-haspopup','menu');}return {card,id};});
  const positions=new Map(friends.map((f,i)=>[f.player.playerId,i]));entries.sort((a,b)=>(positions.get(a.id)??99999)-(positions.get(b.id)??99999));
  if(entries.some((entry,i)=>entry.card!==cards[i]))for(const {card} of entries)list.append(card);
 }
 function closeMenu(focus=false){if(menu){menu.remove();menu=null;}if(menuSource){menuSource.setAttribute('aria-expanded','false');if(focus)menuSource.focus();menuSource=null;}}
 function showMenu(source,id){
  const friend=byId.get(id);if(!friend)return;
  if(menuSource===source){closeMenu(true);return;}closeMenu();menuSource=source;source.setAttribute('aria-expanded','true');
  menu=$('div','social-friend-menu');menu.setAttribute('role','menu');menu.setAttribute('aria-label',friend.player.username+' options');
  const join=friend.state==='playing'&&/^\/(?:play\/|games\/[1-9])/.test(friend.gameURL||'')?$('a','','Join Game'):button('Join Game');join.setAttribute('role','menuitem');
  if(join.tagName==='A')join.href=friend.gameURL;else{join.disabled=true;join.title=friend.state==='playing'?'This game cannot be joined right now.':'This friend is not in a game.';}
  const profile=$('a','','View Profile');profile.href=pathFor(id);profile.setAttribute('role','menuitem');
  const chat=button('Chat');chat.setAttribute('role','menuitem');chat.onclick=()=>{closeMenu();openChat(id);};menu.append(join,profile,chat);doc.body.append(menu);
  const rect=source.getBoundingClientRect(),height=menu.getBoundingClientRect().height,width=190;
  menu.style.left=Math.max(8,Math.min(rect.left,win.innerWidth-width-8))+'px';menu.style.top=Math.max(8,Math.min(rect.bottom+8,win.innerHeight-height-8))+'px';
  (menu.querySelector('a,button:not(:disabled)'))?.focus();
 }
 doc.addEventListener('click',event=>{
  const source=event.target.closest('.social-avatar[data-friend-id],#friends-list a[data-friend-id]');
  if(source&&(source.matches('.social-avatar')||event.target.closest('img,.headshot-wrap'))){event.preventDefault();event.stopPropagation();showMenu(source,Number(source.dataset.friendId));return;}
  if(menu&&!menu.contains(event.target))closeMenu();
 },true);
 doc.addEventListener('keydown',event=>{
  if(!menu)return;if(event.key==='Escape'){event.preventDefault();closeMenu(true);}
  if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){event.preventDefault();const items=[...menu.querySelectorAll('a,button:not(:disabled)')],index=items.indexOf(doc.activeElement);items[event.key==='Home'?0:event.key==='End'?items.length-1:(index+(event.key==='ArrowDown'?1:-1)+items.length)%items.length]?.focus();}
 });
 win.addEventListener('resize',()=>closeMenu());win.addEventListener('scroll',()=>closeMenu(),true);
 function appendMessages(w,messages,older=false){
  const atBottom=w.log.scrollHeight-w.log.scrollTop-w.log.clientHeight<45,oldHeight=w.log.scrollHeight;
  for(const message of [...messages].sort((a,b)=>a.sequence-b.sequence)){
   if(w.messages.has(message.sequence))continue;w.messages.set(message.sequence,message);
   const row=$('div','social-message '+(message.senderId===me.playerId?'social-message-mine':'social-message-theirs'));row.dataset.sequence=message.sequence;
   const bubble=$('p','social-message-text',message.text),time=$('time','social-message-time');time.dateTime=message.createdAt;time.textContent=new Date(message.createdAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});row.append(bubble,time);
   const next=[...w.log.children].find(n=>Number(n.dataset.sequence)>message.sequence);w.log.insertBefore(row,next||null);
  }
  if(older)w.log.scrollTop+=w.log.scrollHeight-oldHeight;
  else if(atBottom)w.log.scrollTop=w.log.scrollHeight;
  w.empty.hidden=w.messages.size>0;w.last=Math.max(w.last,...messages.map(m=>m.sequence),0);w.first=w.messages.size?Math.min(...w.messages.keys()):0;
 }
 async function markRead(w){
  if(w.minimized||doc.hidden||w.reading||!w.cursor||w.seen>=w.cursor||w.log.scrollHeight-w.log.scrollTop-w.log.clientHeight>45)return;
  const sequence=w.cursor;
  w.reading=true;
  try{const data=await api('/api/chat/read',{playerId:w.id,sequence});w.seen=Math.max(w.seen,sequence);const f=byId.get(w.id);if(f){f.unreadCount=data.unreadCount||0;f.unread=f.unreadCount>0;renderContacts();}}catch{}finally{w.reading=false;}
 }
 async function loadMessages(w,older=false){
  if(disposed||w.loading||w.closed||w.minimized||doc.hidden)return;
  w.loading=true;w.older.disabled=true;
  try{
   const query=older&&w.first?'&before='+w.first:w.cursor?'&after='+w.cursor:'';
   const data=await api('/api/chat?playerId='+w.id+query);if(w.closed||disposed)return;
   const initial=!w.messages.size;appendMessages(w,data.messages,older);if(!older)w.cursor=Math.max(w.cursor,...data.messages.map(m=>m.sequence),0);if(initial||older)w.older.hidden=!data.hasMore;
   w.status.textContent='';w.error=false;await markRead(w);
  }catch(error){if(!w.closed){w.status.textContent=error.message;w.error=true;}}
  finally{w.loading=false;w.older.disabled=false;}
 }
 function openChat(id,options={}){
  const friend=byId.get(id);if(!friend)return;
  let w=windows.get(id);if(w){w.minimized=false;w.body.hidden=false;w.toggle.setAttribute('aria-expanded','true');w.input.focus();void loadMessages(w);saveWindows();return;}
  const max=win.innerWidth<760?1:3;if(windows.size>=max){const first=windows.values().next().value;first.closed=true;first.node.remove();windows.delete(first.id);}
  const node=$('section','social-chat-window');node.setAttribute('aria-label','Chat with '+friend.player.username);
  const header=$('header','social-chat-header'),toggle=button(friend.player.username,'social-chat-title');toggle.setAttribute('aria-expanded','true');toggle.prepend(badge(friend.state));
  const count=unreadBadge(friend.unreadCount||0);toggle.append(count);
  const close=button('×','social-chat-close');close.setAttribute('aria-label','Close chat with '+friend.player.username);header.append(toggle,close);
  const body=$('div','social-chat-body'),tools=$('div','social-chat-tools'),profile=$('a','','View Profile');profile.href=pathFor(id);
  const block=button(friend.blockedByMe?'Unblock chat':'Block chat','social-chat-block');tools.append(profile,block);
  const older=button('Load earlier messages','social-load-older');older.hidden=true;
  const log=$('div','social-message-log');log.setAttribute('role','log');log.setAttribute('aria-live','polite');log.setAttribute('aria-relevant','additions');log.setAttribute('aria-label','Messages with '+friend.player.username);
  const empty=$('p','social-chat-empty','No messages yet. Say hello!'),status=$('p','social-chat-status');status.setAttribute('role','status');
  const form=$('form','social-chat-form'),input=$('textarea');input.rows=1;input.maxLength=500;input.placeholder='Send a message';input.setAttribute('aria-label','Message '+friend.player.username);
  const send=$('button','social-chat-send','Send');send.type='submit';form.append(input,send);
  body.append(tools,older,empty,log,status,form);node.append(header,body);chatWindows.append(node);
  w={id,node,toggle,count,body,log,empty,status,input,send,older,block,messages:new Map(),last:0,cursor:0,first:0,seen:0,loading:false,sending:false,error:false,minimized:false,closed:false,pending:null};windows.set(id,w);
  toggle.onclick=()=>{w.minimized=!w.minimized;body.hidden=w.minimized;toggle.setAttribute('aria-expanded',String(!w.minimized));if(!w.minimized){void loadMessages(w);input.focus();}saveWindows();};
  close.onclick=()=>{w.closed=true;windows.delete(id);node.remove();saveWindows();};
  older.onclick=()=>void loadMessages(w,true);
  block.onclick=async()=>{block.disabled=true;try{const data=await api('/api/chat/block',{playerId:id,blocked:!byId.get(id)?.blockedByMe});status.textContent=data.blocked?'Chat blocked.':'Chat unblocked.';await sync();}catch(error){status.textContent=error.message;}finally{block.disabled=false;}};
  form.addEventListener('submit',async event=>{
   event.preventDefault();const text=input.value.trim();if(!text||w.sending)return;
   if(!w.pending||w.pending.text!==text)w.pending={text,clientId:messageId()};
   w.sending=true;send.disabled=true;status.textContent='Sending…';
   try{const data=await api('/api/chat/send',{playerId:id,...w.pending});if(w.closed)return;appendMessages(w,[data.message]);if(input.value.trim()===text)input.value='';w.pending=null;status.textContent='';w.log.scrollTop=w.log.scrollHeight;await markRead(w);}
   catch(error){if(!w.closed)status.textContent=error.message+' Your message is still here; press Send to retry.';}
   finally{w.sending=false;send.disabled=false;}
  });
  input.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();form.requestSubmit();}});
  input.addEventListener('focus',()=>void markRead(w));
  log.addEventListener('scroll',()=>void markRead(w));
  if(options.minimized){w.minimized=true;body.hidden=true;toggle.setAttribute('aria-expanded','false');}else{void loadMessages(w);if(!options.restore)input.focus();}
  saveWindows();
 }
 let restored=false;
 async function sync(){
  if(disposed||syncing||doc.hidden)return;syncing=true;
  try{
   const data=await api('/api/social');if(disposed)return;
   if(me&&me.playerId!==data.me.playerId){for(const w of windows.values()){w.closed=true;w.node.remove();}windows.clear();restored=false;}
   me=data.me;friends=sorted(data.friends);byId=new Map(friends.map(f=>[f.player.playerId,f]));summaryError=false;dock.hidden=false;
   renderContacts();renderHome();enhanceFriendPage();
   for(const [id,w] of windows){const f=byId.get(id);if(f){paintBadge(w.toggle.querySelector('.social-presence'),f.state);w.block.textContent=f.blockedByMe?'Unblock chat':'Block chat';w.input.disabled=f.blocked;w.send.disabled=f.blocked||w.sending;if(f.blocked)w.status.textContent='This conversation is blocked.';}else{w.input.disabled=true;w.send.disabled=true;w.status.textContent='This player is no longer in your friends.';}}
   if(!restored){restored=true;try{const saved=JSON.parse(win.sessionStorage.getItem('epik.privateChat.'+me.playerId)||'null');if(saved?.open){trayBody.hidden=false;trayToggle.setAttribute('aria-expanded','true');}for(const item of (saved?.windows||[]).slice(-3))openChat(item.id,{restore:true,minimized:item.minimized});}catch{}}
  }catch(error){if(error.status===401||error.status===403){dock.hidden=true;for(const w of windows.values()){w.closed=true;w.node.remove();}windows.clear();}else{summaryError=true;if(me)renderContacts();}}
  finally{syncing=false;}
 }
 let ticks=0;
 async function tick(){
  if(disposed)return;
  if(!doc.hidden){if(ticks++%4===0)await sync();for(const w of windows.values())if(!w.minimized)await loadMessages(w);}
  if(!disposed)syncTimer=win.setTimeout(tick,5000);
 }
 const friendObserver=new win.MutationObserver(()=>enhanceFriendPage());const friendList=doc.getElementById('friends-list');if(friendList)friendObserver.observe(friendList,{childList:true});
 doc.addEventListener('visibilitychange',()=>{if(!doc.hidden){void sync();for(const w of windows.values())if(!w.minimized)void loadMessages(w);}});
 win.addEventListener('pagehide',()=>{disposed=true;win.clearTimeout(syncTimer);friendObserver.disconnect();closeMenu();},{once:true});
 void tick();
 return {sync,openChat,closeMenu,refreshChat:id=>windows.has(id)?loadMessages(windows.get(id)):Promise.resolve(),dispose(){disposed=true;win.clearTimeout(syncTimer);friendObserver.disconnect();},windows};
}
if(typeof window!=='undefined'&&typeof document!=='undefined')startSocial();
