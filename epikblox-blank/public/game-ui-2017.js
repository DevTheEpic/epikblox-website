import {mountScreenHelp93} from './screen-effects93.js?v=93';
// Browser presentation for the preserved 2017 CoreScripts layout. Existing
// Epikblox controls keep their listeners, filtering and gameplay connections.
import {source,asset,bindHealth,bindChat,bindStepSlider,helpGroups,convertEngineImages} from './core-ui-2017-port.js?v=86';
import {gameRuntime,gamePlayers} from './gameplay-72.js?v=72';
import {installPlayerList86} from './player-list86.js?v=86';
const images={menu:'Menu/Hamburger.png',chat:'Chat/Chat.png',pack:'Backpack/Backpack.png',players:'Settings/MenuBarIcons/PlayersTabIcon.png',settings:'Settings/MenuBarIcons/GameSettingsTab.png',report:'Settings/MenuBarIcons/ReportAbuseTab.png',help:'Settings/MenuBarIcons/HelpTab.png',record:'Settings/MenuBarIcons/RecordTab.png'};
const icon=name=>'<img class="epik-core-icon" src="'+asset(images[name])+'" alt="" draggable="false">';

export function installGameUI2017(doc=globalThis.document,{fetcher=(...args)=>fetch(...args)}={}){
 if(!doc?.body||doc.documentElement.dataset.epikGameUi==='2017')return ()=>{};
 doc.documentElement.dataset.epikGameUi='2017';
 const win=doc.defaultView,actions=new Map(),cleanups=[convertEngineImages(doc)],pageCleanups=[];let hud,dialog,menuObserver,playerObserver,rootObserver;
 const relationships=new Map(),pendingFriends=new Set();let friendsReadAt=0,friendsLoading=false,disposed=false;
 async function friendJSON(url,body){const response=await fetcher(url,{credentials:'same-origin',cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});const data=await response.json();if(!response.ok)throw Error(data.error||'Friend request could not be saved.');return data;}
 async function loadFriends(){
  if(friendsLoading||Date.now()-friendsReadAt<60000)return;friendsLoading=true;
  try{const data=await friendJSON('/api/friends');if(disposed)return;for(const item of data.items||[])relationships.set(item.player.playerId,item);friendsReadAt=Date.now();}
  catch{friendsReadAt=Date.now()-45000;}finally{friendsLoading=false;if(!disposed)renderPeople();}
 }
 async function requestFriend(person,button){
  if(pendingFriends.has(person.playerId))return;pendingFriends.add(person.playerId);button.disabled=true;button.textContent='Sending…';
  try{const current=await friendJSON('/api/friends?playerId='+person.playerId);let result=current;
   if(!current.self&&!['friends','outgoing'].includes(current.relationship))result=await friendJSON('/api/friends',{playerId:person.playerId,action:current.relationship==='incoming'?'accept':'request',...(current.requestId?{requestId:current.requestId}:{})});
   relationships.set(person.playerId,result);
  }catch(error){if(button.isConnected){button.textContent='Try again';button.title=error.message;}}
  finally{pendingFriends.delete(person.playerId);if(!disposed)renderPeople();}
 }
 function resetCharacter(){
  const runtime=gameRuntime(doc);if(!runtime?.resetPlayer||runtime.joined===false)return;
  runtime.hud.menu.custom('Reset Character',(body,{action,back,close})=>{
   body.append(make('p','Are you sure you want to reset your character?'));
   const row=make('div',undefined,'menu-buttons'),status=make('p');status.setAttribute('role','status');
   const confirm=action('Reset',async()=>{confirm.disabled=true;try{await runtime.resetPlayer();close();}catch{status.textContent='Could not reset. Please try again.';confirm.disabled=false;}});
   row.append(confirm,action('Cancel',back));body.append(row,status);
  });
 }
 for(const [name,value] of Object.entries({'topbar-height':source.topbar.TOPBAR_THICKNESS,'slot-size':source.backpack.ICON_SIZE,'slot-gap':source.backpack.ICON_BUFFER}))doc.documentElement.style.setProperty('--core-'+name,value+'px');
 const make=(tag,text,className)=>{const n=doc.createElement(tag);if(text)n.textContent=text;if(className)n.className=className;return n;};
 function setChat(visible){doc.documentElement.dataset.epikChatHidden=String(!visible);const button=doc.getElementById('epik-chat-topbar');button?.setAttribute('aria-pressed',String(visible));const img=button?.querySelector('img');if(img)img.src=asset(visible?'Chat/ChatDown.png':'Chat/Chat.png');}
 function topButton(id,label,type,click){const b=make('button',undefined,'epik-topbar-button');b.id=id;b.type='button';b.setAttribute('aria-label',label);b.title=label;b.innerHTML=icon(type);b.onclick=click;return b;}
 function decorateChat(){
  const chat=doc.getElementById('epik-chat');if(!chat||chat.dataset.ui2017)return;chat.dataset.ui2017='true';
  cleanSiteIcons(chat);
  const heading=make('div','All','epik-chat-channel');heading.hidden=!source.chat.ShowChannelsBar;chat.prepend(heading);
  const input=doc.getElementById('epik-chat-input');if(input)input.placeholder="To chat click here or press '/' key";
  const safe=doc.getElementById('epik-chat-toggle');if(safe){safe.innerHTML=icon('chat');safe.title='Quick chat';}
  const button=doc.getElementById('epik-chat-topbar');if(button)cleanups.push(bindChat(chat,button));
 }
 function renderPeople(){
  const container=doc.getElementById('epik-menu-players');if(!container)return;
  const rows=[...doc.querySelectorAll('#player-list .pl-row')],roster=gamePlayers(doc);
  const signature=JSON.stringify(rows.map(row=>{const name=row.querySelector('.pl-name')?.textContent||row.textContent,p=roster.find(p=>p.name===name);return [name,p?.playerId,relationships.get(p?.playerId)?.relationship,pendingFriends.has(p?.playerId)];}));
  if(container.dataset.rosterSignature===signature)return;container.dataset.rosterSignature=signature;container.replaceChildren();
  if(!rows.length){container.append(make('p',doc.querySelector('.pl-own-name')?.textContent||'No players connected.'));return;}
  for(const source of rows){const row=make('div',undefined,'epik-menu-player'),name=source.querySelector('.pl-name')?.textContent||source.textContent,person=roster.find(p=>p.name===name),avatar=make('img');avatar.src='/api/avatar-image?user='+encodeURIComponent(name)+'&view=headshot';avatar.alt='';avatar.width=48;avatar.height=48;avatar.onerror=()=>avatar.hidden=true;const label=make(person?.playerId?'a':'span',name,'epik-player-name');if(person?.playerId){label.href='/users/'+person.playerId;label.target='_blank';label.rel='noopener';}row.append(avatar,label);
   if(person?.playerId&&name!==doc.querySelector('.pl-own-name')?.textContent){const relation=relationships.get(person.playerId)?.relationship,friend=make('button',relation==='friends'?'Friends':relation==='outgoing'?'Request Sent':relation==='incoming'?'Accept Friend':'Add Friend','epik-friend-button');friend.type='button';friend.disabled=['friends','outgoing'].includes(relation)||pendingFriends.has(person.playerId);friend.setAttribute('aria-label',friend.textContent+' '+name);friend.onclick=()=>requestFriend(person,friend);row.append(friend);}
   if(name!==doc.querySelector('.pl-own-name')?.textContent){const report=make('button');report.type='button';report.innerHTML='<img src="'+asset('Settings/Players/ReportFlagIcon.png')+'" alt="">';report.setAttribute('aria-label','Report '+name);report.onclick=()=>{actions.get('Report Abuse')?.click();const select=dialog.querySelector('#classic-report-player');if(select){const option=[...select.options].find(o=>o.textContent===name);if(option)select.value=option.value;}};row.append(report);}
   container.append(row);}
  if(hud?.dataset.menuOpen==='true')loadFriends();
 }
 function goPlayers(){
  const back=[...dialog.querySelectorAll('button')].find(b=>b.textContent.trim()==='Back'||b.textContent.trim()==='Cancel');
  if(back)back.click();else{const toggle=doc.getElementById('classic-menu-button');toggle.click();toggle.click();}
 }
 function decorateMenu(){
  if(!dialog||dialog.querySelector(':scope > .epik-menu-tabs'))return;
  const page=dialog.dataset.page;
  if(!['main','settings','help','report'].includes(page))return;
  menuObserver.disconnect();for(const stop of pageCleanups.splice(0))stop();
  try{
   if(page!=='main'&&!actions.size){
    const selected=dialog.querySelector('select')?.value;
    const back=[...dialog.querySelectorAll('button')].find(b=>['Back','Cancel'].includes(b.textContent.trim()));
    if(back){back.click();for(const b of dialog.querySelectorAll('button'))actions.set(b.textContent.trim(),b);actions.get({settings:'Game Settings',help:'Help',report:'Report Abuse'}[page])?.click();if(page==='report'&&selected)dialog.querySelector('select').value=selected;}
   }
   const title=dialog.querySelector('h2');
   if(page==='main')for(const button of dialog.querySelectorAll('button'))actions.set(button.textContent.trim(),button);
   const content=make('div',undefined,'epik-menu-content');
   if(page==='main'){
    content.id='epik-menu-players';title.textContent='Players';
    for(const n of [...dialog.children])if(n!==title)n.remove();
   }else{
    for(const n of [...dialog.children])if(n!==title)content.append(n);
    const back=[...content.querySelectorAll('button')].find(b=>b.textContent.trim()==='Back');if(back)back.hidden=true;
    title.textContent=page==='settings'?'Settings':page==='help'?'Help':'Report';
   }
   if(page==='help'){const old=content.querySelector('dl');if(old){const groups=make('div',undefined,'epik-help-groups');for(const [heading,rows] of helpGroups){const group=make('section');group.append(make('h3',heading));const dl=make('dl');for(const [label,key] of rows)dl.append(make('dt',label),make('dd',key));group.append(dl);groups.append(group);}old.replaceWith(groups);}}
   if(page==='help')pageCleanups.push(mountScreenHelp93(content,doc));
   if(page==='settings')decorateSettings(content);
   const tabs=make('nav',undefined,'epik-menu-tabs');tabs.setAttribute('aria-label','Game menu');
   const choices=[['Players','players','main',goPlayers],['Settings','settings','settings',()=>actions.get('Game Settings')?.click()],['Report','report','report',()=>actions.get('Report Abuse')?.click()],['Help','help','help',()=>actions.get('Help')?.click()],['Record','record','record',()=>{
    for(const button of tabs.children)button.removeAttribute('aria-current');tabs.lastElementChild.setAttribute('aria-current','page');
    content.removeAttribute('id');content.replaceChildren();title.textContent='Record';
    for(const [heading,labels] of [['Screenshot',['Screenshot']],['Video',['Record Video','Stop Recording']]]){content.append(make('h3',heading));for(const label of labels){const action=actions.get(label);if(action){if(label==='Screenshot')action.textContent='Take Screenshot';content.append(action);}}}
   }]];
   for(const [label,type,id,activate] of choices){const button=make('button');button.type='button';button.innerHTML='<img class="epik-core-icon" src="'+source.tabs.find(t=>t.label===label).image+'" alt=""><span>'+label+'</span>';if(page===id)button.setAttribute('aria-current','page');button.onclick=activate;tabs.append(button);}
   const footer=make('div',undefined,'epik-menu-footer');
   const reset=make('button',undefined,'epik-reset-button');reset.type='button';reset.append(make('kbd','R'),make('span','Reset Character'));reset.disabled=!gameRuntime(doc)?.resetPlayer||gameRuntime(doc)?.joined===false;reset.onclick=resetCharacter;footer.append(reset);
   for(const [label,key] of [['Leave Game','L'],['Resume Game','Esc']]){const button=actions.get(label);if(!button)continue;const image=make('img');image.src=asset('Settings/Help/'+(key==='L'?'LeaveIcon':'EscapeIcon')+'.png');image.alt=key;button.replaceChildren(image,make('span',label));footer.append(button);}
   dialog.prepend(tabs);dialog.append(content,footer);if(page==='main')renderPeople();
  }finally{menuObserver.observe(dialog,{childList:true});}
 }
 function attachHUD(){
  const root=doc.getElementById('classic-hud');if(!root||root===hud)return;
  const nextDialog=root.querySelector('#classic-menu-dialog');if(!nextDialog)return;
  rootObserver?.disconnect();playerObserver?.disconnect();menuObserver?.disconnect();actions.clear();hud=root;dialog=nextDialog;
  cleanSiteIcons(root);
  const dock=root.querySelector('#classic-menu-dock'),menu=root.querySelector('#classic-menu-button'),pack=root.querySelector('#inventory-toggle');
  menu.innerHTML=icon('menu');menu.setAttribute('aria-label','Game menu');menu.title='Game menu (Esc)';
  dock.append(topButton('epik-chat-topbar','Chat','chat',()=>setChat(doc.documentElement.dataset.epikChatHidden==='true')));
  const players=topButton('epik-players-topbar','Players','players',()=>{const list=doc.getElementById('player-list');list.dataset.uiHidden=String(list.dataset.uiHidden!=='true');players.setAttribute('aria-pressed',String(list.dataset.uiHidden!=='true'));});dock.append(players);
  if(pack){dock.append(pack);pack.firstElementChild.src=asset('Backpack/Backpack.png');}
  root.querySelector('#health-label')?.remove();cleanups.push(bindHealth(root));
  const name=make('button',undefined,'epik-topbar-name');name.type='button';name.title='Toggle player list';name.onclick=()=>players.click();dock.append(name);
  function sync(){
   name.textContent=root.querySelector('.pl-own-name')?.textContent||'';
   const open=root.dataset.menuOpen==='true';const chat=doc.getElementById('epik-chat');if(chat)chat.inert=open;menu.querySelector('img').src=asset(open?'Menu/HamburgerDown.png':'Menu/Hamburger.png');for(const b of dock.querySelectorAll('button:not(#classic-menu-button)'))b.disabled=open;
  }
  rootObserver=new win.MutationObserver(sync);rootObserver.observe(root,{attributes:true,attributeFilter:['data-menu-open']});
  const list=root.querySelector('#player-list');if(list){playerObserver=new win.MutationObserver(()=>{sync();renderPeople();});playerObserver.observe(list,{childList:true,subtree:true,characterData:true});}
  menuObserver=new win.MutationObserver(decorateMenu);menuObserver.observe(dialog,{childList:true});sync();decorateMenu();setChat(true);cleanups.push(installPlayerList86(root));
 }
 function decorateSettings(content){
  for(const input of [...content.querySelectorAll(':scope > input,:scope > select')]){const label=content.querySelector('label[for="'+input.id+'"]');if(!label)continue;const row=make('div',undefined,'epik-setting-row'),control=make('div',undefined,'epik-setting-control');input.before(row);row.append(label,control);control.append(input);const output=content.querySelector('output[for="'+input.id+'"]');if(output)control.append(output);}
  for(const slider of content.querySelectorAll('input[type=range]'))pageCleanups.push(bindStepSlider(slider));
 }
 function cleanSiteIcons(root){root.setAttribute('data-no-icons','');for(const el of root.querySelectorAll('.with-control-icon')){el.classList.remove('with-control-icon');el.removeAttribute('data-control-icon');el.style.removeProperty('--control-icon');}}
 const observe=new win.MutationObserver(()=>{attachHUD();decorateChat();});observe.observe(doc.body,{childList:true});attachHUD();decorateChat();
 const key=event=>{
  if(event.repeat||event.ctrlKey||event.metaKey||event.altKey||event.target.closest?.('input,textarea,select,[contenteditable=true]'))return;
  if(event.key==='/'||event.key==='Enter')setChat(true);
  if(hud?.dataset.menuOpen==='true'&&event.key.toLowerCase()==='l'){event.preventDefault();actions.get('Leave Game')?.click();}
  if(hud?.dataset.menuOpen==='true'&&event.key.toLowerCase()==='r'){event.preventDefault();resetCharacter();}
 };
 const runtimeChanged=()=>{renderPeople();const reset=doc.querySelector('.epik-reset-button');if(reset)reset.disabled=!gameRuntime(doc)?.resetPlayer||gameRuntime(doc)?.joined===false;};
 doc.addEventListener('epik-roster-change',runtimeChanged);doc.addEventListener('epik-runtime-ready',runtimeChanged);
 win.addEventListener('keydown',key,true);
 return ()=>{disposed=true;observe.disconnect();rootObserver?.disconnect();playerObserver?.disconnect();menuObserver?.disconnect();win.removeEventListener('keydown',key,true);doc.removeEventListener('epik-roster-change',runtimeChanged);doc.removeEventListener('epik-runtime-ready',runtimeChanged);for(const stop of [...cleanups,...pageCleanups])stop();delete doc.documentElement.dataset.epikGameUi;};
}
if(globalThis.document)installGameUI2017();
