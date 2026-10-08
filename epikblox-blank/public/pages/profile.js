import {dateText} from '/site.js';
import {paintAvatar} from '/avatars.js';
import {$,element,api,time} from '/pages/community.js';
import {getSession} from '/site.js';
import {renderProfileStats} from '/profile-stats.js?v=1';
const playerId=location.pathname.match(/^\/users\/([1-9][0-9]*)\/?$/)?.[1];
async function load(){
  try{
    if(!playerId)throw new Error('Choose a player from the Members page to view their profile.');
    const {player,stats,recentTopics,gameplayStats}=await api('/api/users/'+playerId);
    renderProfileStats(document,gameplayStats);
    document.title=player.username+' – EpikBlox';
    $('player-name').textContent=player.username;
    $('player-number').textContent='Player #'+player.playerId;
    $('joined').textContent=dateText(player.joinedAt);
    $('membership').textContent=player.isAlphaUser?'Alpha Player':'Player';
    $('topic-total').textContent=String(stats.topics);$('reply-total').textContent=String(stats.replies);
    $('post-total').textContent=String(stats.topics+stats.replies);
    $('profile-avatar').alt=player.username+"'s character";
    paintAvatar($('profile-avatar'),player.bodyColors,player.username,player.material,player.equippedItems,player.face);
    // Older profile HTML can remain in a service binding during a deployment.
    if(!$('profile-badges')){
      const panel=element('section','community-panel profile-badges-panel'),heading=element('h2','community-bar','Badges'),list=element('ul','profile-badges'),empty=element('p','empty-state','This player has not earned any badges yet.');
      heading.id='badges-heading';list.id='profile-badges';empty.id='no-badges';panel.setAttribute('aria-labelledby',heading.id);panel.append(heading,list,empty);$('profile').insertBefore(panel,$('recent-topics').closest('section'));
    }
    const badges=player.badges||[];$('profile-badges').replaceChildren();
    for(const badge of badges){
      const item=element('li','profile-badge'),image=element('img');image.src=badge.image;image.alt=badge.name;image.width=64;image.height=64;
      const name=element('strong','',badge.name),description=element('span','',badge.description);item.append(image,name,description);$('profile-badges').append(item);
    }
    $('no-badges').hidden=Boolean(badges.length);
    $('recent-topics').replaceChildren();
    for(const topic of recentTopics){
      const item=element('li');const link=element('a','',topic.title);link.href='/forums#topic/'+topic.id;
      item.append(link,time(topic.createdAt));$('recent-topics').append(item);
    }
    $('no-topics').hidden=Boolean(recentTopics.length);$('profile').hidden=false;$('profile-status').textContent='';
    const button=$('add-friend'),session=await getSession();
    if(!session.loggedIn||Number(playerId)===session.playerId){button.hidden=true;return;}
    let friendship=await api('/api/friends?playerId='+playerId);
    const paintFriend=()=>{button.textContent=({none:'Add Friend!',outgoing:'Cancel Request',incoming:'Accept Friend Request',friends:'Remove Friend'})[friendship.relationship];};
    paintFriend();button.onclick=async()=>{
      button.disabled=true;
      try{friendship=await api('/api/friends',{playerId:Number(playerId),requestId:friendship.requestId,action:({none:'request',outgoing:'cancel',incoming:'accept',friends:'remove'})[friendship.relationship]});paintFriend();$('profile-status').textContent=friendship.relationship==='outgoing'?'Friend request sent.':'';}
      catch(error){$('profile-status').textContent=error.message;}finally{button.disabled=false;}
    };
  }catch(error){if(error.status===404){location.replace('/404');return;}$('profile-status').textContent=error.message;}
}
load();
