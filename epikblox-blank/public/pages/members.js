import {dateText} from '/site.js?v=build-59';
import {queueAvatarPortrait,cancelAvatarPreview} from '/avatars.js?v=build-59';
import {$,element,playerLink,api} from '/pages/community.js';
let cursor='',revision=0,controller,busy=false;
const params=new URLSearchParams(location.search);
$('member-search').value=params.get('q')||'';
$('member-sort').value=['oldest','newest','name'].includes(params.get('sort'))?params.get('sort'):'oldest';
function card(member){
  const article=element('article','member member-card');
  const avatar=new Image(90,130);avatar.alt=member.username+"'s character";
  const portrait=playerLink(member,'member-portrait');portrait.textContent='';portrait.append(avatar);
  const details=element('div');const name=element('h2');name.append(playerLink(member));
  details.append(element('p','member-number','Player #'+member.playerId),name,
    element('p','muted','Joined '+dateText(member.joinedAt)));
  if(member.isAlphaUser)details.append(element('span','member-badge','Alpha Player'));
  article.append(portrait,details);queueAvatarPortrait(avatar,member.bodyColors,member.username,member.material,member.equippedItems,member.face,'headshot');
  return article;
}
async function load(reset=false){
  if(!reset&&busy)return;
  if(reset){controller?.abort();controller=new AbortController();cursor='';for(const image of $('members').querySelectorAll('img'))cancelAvatarPreview(image);$('members').replaceChildren();}
  const ticket=++revision;busy=true;$('more').disabled=true;$('members').setAttribute('aria-busy','true');
  $('status').textContent='Loading members…';
  const query=new URLSearchParams({q:$('member-search').value.trim(),sort:$('member-sort').value});
  history.replaceState(null,'','/members?'+query);
  if(cursor)query.set('after',cursor);
  try{
    const data=await api('/api/members?'+query,undefined,controller.signal);
    if(ticket!==revision)return;
    $('members').append(...data.members.map(card));cursor=data.nextCursor||'';
    $('more').hidden=!cursor;$('more').textContent='Load more members';
    $('member-count').textContent=data.total+' '+(data.total===1?'player':'players')+(query.get('q')?' found':' in the community');
    $('status').textContent=$('members').children.length?'':'No players match that name. Try another search.';
  }catch(error){if(ticket===revision&&error.name!=='AbortError'){
    $('status').textContent=error.message;$('more').hidden=false;$('more').textContent='Try again';
  }}finally{if(ticket===revision){busy=false;$('more').disabled=false;$('members').setAttribute('aria-busy','false');}}
}
$('member-filters').onsubmit=event=>{event.preventDefault();load(true);};
$('member-sort').onchange=()=>load(true);
$('clear-search').onclick=()=>{$('member-search').value='';load(true);};
$('more').onclick=()=>load();
load(true);
