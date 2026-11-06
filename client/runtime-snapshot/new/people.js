import {attachPresence} from '/presence-badge.js';
import {requireUser,dateText} from '/new/client/site.js?v=build-59';
import {api} from '/new/client/pages/community.js';
import {queueAvatarPortrait,cancelAvatarPreview} from '/avatars.js?v=build-59';

const $=id=>document.getElementById(id);
const page=document.body.dataset.epikOriginalPage;
const controller=new AbortController();
const cards=new Map();
let disposed=false,busy=false,cursor='',revision=0,friendRows=[];
const validPerson=person=>person&&Number.isSafeInteger(Number(person.playerId))&&Number(person.playerId)>0&&typeof person.username==='string';
function disposeCard(card){for(const image of card.querySelectorAll('img'))cancelAvatarPreview(image);card.remove();}
function personCard(person,{info='',actions=[]}={}){
 const node=$('people-card-template').content.firstElementChild.cloneNode(true);
 const href="/users/"+Number(person.playerId);
 node.querySelectorAll('[data-person-link]').forEach(link=>link.href=href);
 const name=node.querySelector('[data-person-name]');name.textContent=person.username;name.title=person.username;
 node.querySelector('[data-person-info]').textContent=info;
 const image=node.querySelector('[data-person-image]');image.alt=person.username+"'s headshot";
 attachPresence(node.querySelector('.avatar-card-fullbody'),person);
 queueAvatarPortrait(image,person.bodyColors,person.username,person.material,person.equippedItems,person.face,'headshot');
 const controls=node.querySelector('[data-person-actions]');
 const buttons=[...controls.children];
 for(let i=0;i<buttons.length;i++){
  const button=buttons[i],action=actions[i];
  if(!action){button.remove();continue;}
  button.textContent=action.title;button.onclick=()=>action.run(button);
 }
 controls.hidden=!actions.length;
 return node;
}
function report(message){if(!disposed)$('status').textContent=message;}
function chooseTab(){
 if(page!=='friends')return;
 const aliases={'friend-requests':'incoming','sent-requests':'outgoing','my-friends':'friends'};
 const hash=location.hash.slice(1),active=aliases[hash]||(['friends','incoming','outgoing'].includes(hash)?hash:'friends');
 for(const link of document.querySelectorAll('[data-friend-tab]')){
  const selected=link.dataset.friendTab===active;link.setAttribute('aria-selected',String(selected));link.parentElement.classList.toggle('active',selected);$(link.dataset.friendTab+'-panel').hidden=!selected;
 }
}
async function friendAction(row,action,title,button){
 if(busy||disposed)return;busy=true;button.disabled=true;
 try{
  await api('/api/friends',{action,playerId:row.player.playerId,requestId:row.requestId},controller.signal);
  await loadFriends(false);report(title+' completed.');
 }catch(error){if(error.name!=='AbortError')report(error.message);}
 finally{busy=false;if(button.isConnected)button.disabled=false;}
}
function paintFriends(){
 const wanted=new Set(friendRows.map(row=>row.relationship+':'+row.player.playerId));
 for(const [key,entry] of cards)if(!wanted.has(key)){disposeCard(entry.node);cards.delete(key);}
 for(const state of ['friends','incoming','outgoing']){
  const list=$(state+'-list'),items=friendRows.filter(row=>row.relationship===state);
  list.querySelectorAll('.people-empty').forEach(node=>node.remove());
  $(state+'-count').textContent='('+items.length+')';
  if(!items.length){const empty=document.createElement('li');empty.className='people-empty';empty.textContent=state==='friends'?'Find a player in Members and choose Add Friend!':state==='incoming'?'You have no friend requests.':'You have no sent requests.';list.append(empty);}
  for(const row of items){
   const key=state+':'+row.player.playerId,signature=JSON.stringify(row),existing=cards.get(key);
   if(existing?.signature===signature)continue;
   if(existing)disposeCard(existing.node);
   const choices=state==='friends'?[['remove','Remove Friend']]:state==='incoming'?[['decline','Ignore'],['accept','Accept']]:[['cancel','Cancel Request']];
   const node=personCard(row.player,{actions:choices.map(([action,title])=>({title,run:button=>friendAction(row,action,title,button)}))});
   list.append(node);cards.set(key,{node,signature});
  }
 }
 $('friends-more').hidden=!cursor;$('friend-content').hidden=false;chooseTab();
}
async function loadFriends(more){
 const ticket=++revision;
 const data=await api('/api/friends'+(more&&cursor?'?after='+encodeURIComponent(cursor):''),undefined,controller.signal);
 if(disposed||ticket!==revision)return;
 const rows=(Array.isArray(data.items)?data.items:[]).filter(row=>['friends','incoming','outgoing'].includes(row.relationship)&&validPerson(row.player));
 const combined=more?[...friendRows,...rows]:rows;
 friendRows=[...new Map(combined.map(row=>[row.relationship+':'+row.player.playerId,row])).values()];
 cursor=typeof data.nextCursor==='string'?data.nextCursor:'';paintFriends();report('');
}
async function loadMembers(reset=false){
 if((busy&&!reset)||disposed)return;
 const ticket=++revision;busy=true;$('members-more').disabled=true;
 if(reset){cursor='';for(const entry of cards.values())disposeCard(entry.node);cards.clear();$('Results').replaceChildren();}
 $('Results').setAttribute('aria-busy','true');report('Loading members…');
 const query=new URLSearchParams({q:$('people-search-keyword').value.trim(),sort:$('member-sort').value});
 const url=new URL(location.href);url.search=query.toString();history.replaceState(null,'',url.pathname+url.search+url.hash);
 if(cursor)query.set('after',cursor);
 try{
  const data=await api('/api/members?'+query,undefined,controller.signal);
  if(disposed||ticket!==revision)return;
  for(const person of (Array.isArray(data.members)?data.members:[]).filter(validPerson)){
   const key=String(person.playerId);if(cards.has(key))continue;
   const node=personCard(person,{info:'Player #'+person.playerId+' · Joined '+dateText(person.joinedAt)});$('Results').append(node);cards.set(key,{node});
  }
  cursor=typeof data.nextCursor==='string'?data.nextCursor:'';
  $('members-more').hidden=!cursor;$('members-more').textContent='Load more members';
  $('member-count').textContent=Number.isFinite(Number(data.total))?Number(data.total)+' '+(Number(data.total)===1?'player':'players'):'';
  report(cards.size?'':'No players match that name. Try another search.');
 }catch(error){if(!disposed&&ticket===revision&&error.name!=='AbortError'){report(error.message);$('members-more').hidden=false;$('members-more').textContent='Try again';}}
 finally{if(!disposed&&ticket===revision){busy=false;$('members-more').disabled=false;$('Results').setAttribute('aria-busy','false');}}
}
if(page==='friends'){
 window.addEventListener('hashchange',chooseTab);chooseTab();
 $('friends-more').onclick=async()=>{if(busy)return;busy=true;try{await loadFriends(true);}catch(error){report(error.message);}finally{busy=false;}};
 try{if(await requireUser())await loadFriends(false);}catch(error){if(error.name!=='AbortError')report(error.message);}
}else if(page==='members'){
 const params=new URLSearchParams(location.search);$('people-search-keyword').value=params.get('q')||'';
 $('member-sort').value=['oldest','newest','name'].includes(params.get('sort'))?params.get('sort'):'oldest';
 $('members-search').onsubmit=event=>{event.preventDefault();loadMembers(true);};$('member-sort').onchange=()=>loadMembers(true);$('members-more').onclick=()=>loadMembers();
 loadMembers(true);
}
window.addEventListener('pagehide',()=>{disposed=true;revision++;controller.abort();for(const entry of cards.values())disposeCard(entry.node);cards.clear();});
// A restored document has aborted requests from its previous visit. Start a
// fresh, bounded load rather than leaving its controls attached to that visit.
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
