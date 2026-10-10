import {playerColor} from './player-colors.js';
import {badgeFor} from './player-badges.js';
import {roleFor} from './chat-roles.js';
import {readJSONResponse} from './json-response.js';

// Texture IDs and interactions follow the original Roblox PlayerListScript.
// See assets/ui-2013/sources.json for the unmodified images and source scripts.
export function createClassicPlayerList({root,playerName='',blocked=()=>false,resetInput=()=>{},report=()=>{},onFriends=()=>{},fetcher=(...args)=>fetch(...args)}) {
 const doc=root.ownerDocument,win=doc.defaultView,asset='/assets/ui-2013/';
 const list=doc.createElement('section');list.id='player-list';list.setAttribute('aria-label','Players');
 list.innerHTML='<button type="button" class="pl-header" aria-label="Expand player list" title="Expand player list (Tab); right-click to collapse"><span class="pl-own-name"></span><span class="pl-own-score"></span></button><div class="pl-columns" aria-hidden="true"><span>Players</span><span>KOs</span><span>WOs</span></div><div class="pl-scroll" role="list" aria-label="Players and scores"></div><button type="button" class="pl-bottom" aria-label="Minimize player list" title="Minimize, or drag to resize"><img class="pl-arrow" alt="" draggable="false"></button>';
 root.append(list);
 const header=list.querySelector('.pl-header'),scroll=list.querySelector('.pl-scroll'),bottom=list.querySelector('.pl-bottom');
 const popup=doc.createElement('div');popup.className='pl-popup';popup.hidden=true;popup.setAttribute('role','dialog');popup.setAttribute('aria-label','Player actions');root.append(popup);
 const make=(tag,text,cls)=>{const node=doc.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node;};
 let roster=[],signature='',own=null,expanded=false,maximized=false,minimized=false,tabified=doc.body.classList.contains('building')&&win.innerWidth<800,disposed=false,popupGeneration=0,selected=null,drag=null,skipClick=false,friendLoaded=false;
 const relationships=new Map();
 function closePopup(){popupGeneration++;popup.hidden=true;popup.replaceChildren();selected=null;}
 function paintArrow(){bottom.querySelector(".pl-arrow").src=asset+(minimized||tabified?"PlayerListExpand.png":"PlayerListCollapse.png");}
 function layout(){
  paintArrow();
  list.dataset.expanded=String(expanded);list.dataset.maximized=String(maximized);list.dataset.minimized=String(minimized);list.dataset.tabified=String(tabified);
  header.setAttribute('aria-expanded',String(!tabified&&(expanded||maximized)));
  header.setAttribute('aria-label',tabified?'Restore player list':maximized?'Restore player list size':'Expand player list');
  bottom.setAttribute('aria-label',minimized||tabified?'Restore player list':'Minimize player list');
  scroll.inert=minimized||tabified;scroll.setAttribute('aria-hidden',String(minimized||tabified));
  closePopup();
 }
 function toggleMaximize(){tabified=false;minimized=false;maximized=!maximized;layout();}
 header.onclick=()=>{resetInput();if(tabified){tabified=false;minimized=false;}else if(!expanded)expanded=true;else maximized=!maximized;layout();};
 header.oncontextmenu=e=>{e.preventDefault();resetInput();if(tabified)tabified=false;else if(maximized)maximized=false;else if(expanded)expanded=false;else tabified=true;layout();};
 bottom.onclick=()=>{if(skipClick){skipClick=false;return;}resetInput();if(tabified)tabified=false;else minimized=!minimized;layout();};
 const move=e=>{
  if(!drag||e.pointerId!==drag.id)return;
  if(Math.abs(e.clientY-drag.y)>3){drag.moved=true;minimized=false;paintArrow();list.dataset.minimized='false';scroll.inert=false;scroll.setAttribute('aria-hidden','false');scroll.style.maxHeight=Math.max(20,Math.min(win.innerHeight*.7,drag.height+e.clientY-drag.y))+'px';}
 };
 const end=e=>{if(!drag||e.pointerId!==drag.id)return;skipClick=drag.moved;drag=null;};
 bottom.addEventListener('pointerdown',e=>{if(e.button!==0)return;skipClick=false;resetInput();closePopup();drag={id:e.pointerId,y:e.clientY,height:scroll.getBoundingClientRect().height,moved:false};bottom.setPointerCapture?.(e.pointerId);});
 bottom.addEventListener('pointermove',move);bottom.addEventListener('pointerup',end);bottom.addEventListener('pointercancel',()=>{drag=null;skipClick=false;});
 function key(e){
  if(blocked()||e.defaultPrevented||e.repeat||e.ctrlKey||e.metaKey||e.altKey)return;
  if(e.key==='Escape'&&!popup.hidden){e.preventDefault();closePopup();return;}
  // Keep ordinary Tab focus navigation whenever the player is using interface controls.
  if(e.key!=='Tab'||e.shiftKey||e.target?.closest?.('input,textarea,select,button,a,[contenteditable="true"]'))return;
  e.preventDefault();resetInput();toggleMaximize();
 }
 win.addEventListener('keydown',key);
 const outside=e=>{if(!popup.hidden&&!popup.contains(e.target)&&!scroll.contains(e.target))closePopup();};
 doc.addEventListener('pointerdown',outside);
 function paintOwn(){
  const name=list.querySelector('.pl-own-name'),score=list.querySelector('.pl-own-score'),nextName=own?.name||playerName||'Players',nextScore=own?String(Number(own.kos)||0):'';
  if(name.textContent!==nextName)name.textContent=nextName;if(score.textContent!==nextScore)score.textContent=nextScore;
 }
 function paintRows(){
  const top=scroll.scrollTop,focusId=scroll.contains(doc.activeElement)?doc.activeElement?.dataset.id:null;
  scroll.replaceChildren();
  const sorted=[...roster].sort((a,b)=>(Number(b.kos)||0)-(Number(a.kos)||0)||String(a.name).localeCompare(String(b.name)));
  const teams=new Map();for(const p of sorted){const key=p.team||'';if(!teams.has(key))teams.set(key,[]);teams.get(key).push(p);}
  const grouped=[...teams].sort((a,b)=>b[1].reduce((n,p)=>n+(Number(p.kos)||0),0)-a[1].reduce((n,p)=>n+(Number(p.kos)||0),0));
  for(const [team,players] of grouped){
   if(team){const row=make('div',undefined,'pl-team');row.setAttribute('role','listitem');const swatch=make('span',undefined,'pl-team-color');swatch.style.backgroundColor=team;row.append(swatch,make('span',players[0].teamName||'Team '+team),make('span',players.reduce((n,p)=>n+(Number(p.kos)||0),0)));scroll.append(row);}
   for(const p of players){
    const row=make('button',undefined,'pl-row');row.type='button';row.dataset.id=String(p.id);row.setAttribute('role','listitem');row.title=p.name+' · '+(p.kos||0)+' KOs · '+(p.wipeouts||0)+' WOs';
    const name=make('span',undefined,'pl-player'),label=make('span',p.name,'pl-name');label.style.color=p.nameColor||playerColor(p.name);
    const relation=relationships.get(p.playerId)?.relationship;
    if(relation&&relation!=='none'){const icon=make('img');icon.src=asset+(relation==='friends'?'friend':relation)+'.png';icon.alt=relation==='friends'?'Friend':relation==='incoming'?'Incoming friend request':'Friend request sent';name.append(icon);}
    name.append(label);const badge=badgeFor(p.name),role=roleFor(p.name);
    if(role?.label==='Co-owner'){const tag=make('span',' [Co-owner]','pl-role');tag.style.color=role.color;name.append(tag);}
    if(badge){const icon=make('img');icon.src=badge.src;icon.alt=badge.title;name.append(icon);}
    row.append(name,make('span',p.kos||0),make('span',p.wipeouts||0));row.onclick=()=>openPlayer(p,row);scroll.append(row);
   }
  }
  scroll.scrollTop=top;
  if(focusId){const row=[...scroll.querySelectorAll('.pl-row')].find(row=>row.dataset.id===focusId);row?.focus({preventScroll:true});}
  if(selected&&!roster.some(p=>p.id===selected.id))closePopup();
 }
 async function json(url,body){const response=await fetcher(url,{credentials:'same-origin',cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});const data=await readJSONResponse(response,'Player service');if(!response.ok)throw new Error(data.error||'Unable to load player actions.');return data;}
 function popupButton(label,action){const b=make('button',label);b.type='button';b.onclick=action;popup.append(b);return b;}
 async function openPlayer(p,row){
  resetInput();closePopup();selected=p;popup.hidden=false;const generation=popupGeneration;
  const bounds=row.getBoundingClientRect(),listBounds=list.getBoundingClientRect();popup.style.left=Math.max(8,listBounds.left-168)+'px';popup.style.top=Math.max(8,Math.min(win.innerHeight-240,bounds.top))+'px';
  const title=make('strong',p.name,'pl-popup-title');popup.append(title);
  if(Number.isSafeInteger(p.playerId)&&p.playerId>0){const link=make('a','View Profile');link.href='/users/'+p.playerId;link.target='_blank';link.rel='noopener';popup.append(link);}
  if(p.name===playerName){popupButton('Close',closePopup);return;}
  if(!Number.isSafeInteger(p.playerId)||p.playerId<=0){popup.append(make('p','Player actions are unavailable until the game server updates.'));popupButton('Close',closePopup);return;}
  const loading=make('p','Loading…');popup.append(loading);
  const current=()=>!disposed&&!popup.hidden&&generation===popupGeneration;
  try{
   const data=await json('/api/friends?playerId='+p.playerId);if(!current())return;loading.remove();relationships.set(p.playerId,data);paintRows();
   const action=async kind=>{
    if(!current())return;for(const b of popup.querySelectorAll('button'))b.disabled=true;
    try{const result=await json('/api/friends',{playerId:p.playerId,action:kind,...(data.requestId?{requestId:data.requestId}:{})});relationships.set(p.playerId,result);if(current()){closePopup();paintRows();}}
    catch(error){if(current()){loading.textContent=error.message;popup.append(loading);for(const b of popup.querySelectorAll('button'))b.disabled=false;}}
   };
   if(!data.self){
    if(data.relationship==='friends')popupButton('UnFriend Player',()=>action('remove'));
    else if(data.relationship==='outgoing')popupButton('Revoke Friend Request',()=>action('cancel'));
    else if(data.relationship==='incoming'){popupButton('Accept Friend Request',()=>action('accept'));popupButton('Decline Friend Request',()=>action('decline'));}
    else popupButton('Send Friend Request',()=>action('request'));
   }
  }catch(error){if(!current())return;loading.textContent=error.message;}
  if(current()){popupButton('Report Abuse',()=>{closePopup();report(p);});popupButton('Close',closePopup);}
 }
 async function loadFriends(){
  if(friendLoaded||!playerName)return;friendLoaded=true;
  try{const data=await json('/api/friends');if(disposed)return;for(const row of data.items||[])relationships.set(row.player.playerId,row);paintRows();onFriends(data);}catch{friendLoaded=false;}
 }
 // One background read; never poll from a render frame or delay the game loading.
 const timer=playerName?win.setInterval(()=>{friendLoaded=false;loadFriends();},60000):null;
 paintOwn();layout();
 return {
  update(players){
   const next=players.map(p=>({id:p.id,playerId:p.playerId,name:p.name,kos:p.kos||0,wipeouts:p.wipeouts||0,team:p.team||'',teamName:p.teamName||'',nameColor:p.nameColor||''}));
   const key=JSON.stringify(next);if(key===signature)return;signature=key;roster=next;own=roster.find(p=>p.name===playerName)||own;paintOwn();paintRows();
  },
  ready(){loadFriends();},
  status(p){if(p?.name){own=p;paintOwn();}},
  get players(){return roster;},closePopup,
  destroy(){disposed=true;closePopup();if(timer)win.clearInterval(timer);win.removeEventListener('keydown',key);doc.removeEventListener('pointerdown',outside);list.remove();popup.remove();}
 };
}
