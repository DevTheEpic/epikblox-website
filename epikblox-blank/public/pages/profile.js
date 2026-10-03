import {dateText} from '/site.js';
import {paintAvatar} from '/avatars.js';
import {$,element,api,time} from '/pages/community.js';
const playerId=location.pathname.match(/^\/users\/([1-9][0-9]*)\/?$/)?.[1];
async function load(){
  try{
    if(!playerId)throw new Error('Choose a player from the Members page to view their profile.');
    const {player,stats,recentTopics}=await api('/api/users/'+playerId);
    document.title=player.username+' – EpikBlox';
    $('player-name').textContent=player.username;
    $('player-number').textContent='Player #'+player.playerId;
    $('joined').textContent=dateText(player.joinedAt);
    $('membership').textContent=player.isAlphaUser?'Alpha Player':'Player';
    $('topic-total').textContent=String(stats.topics);$('reply-total').textContent=String(stats.replies);
    $('post-total').textContent=String(stats.topics+stats.replies);
    $('profile-avatar').alt=player.username+"'s character";
    paintAvatar($('profile-avatar'),player.bodyColors,player.username,player.material,player.equippedItems,player.face);
    $('recent-topics').replaceChildren();
    for(const topic of recentTopics){
      const item=element('li');const link=element('a','',topic.title);link.href='/forums#topic/'+topic.id;
      item.append(link,time(topic.createdAt));$('recent-topics').append(item);
    }
    $('no-topics').hidden=Boolean(recentTopics.length);$('profile').hidden=false;$('profile-status').textContent='';
  }catch(error){if(error.status===404){location.replace('/404');return;}$('profile-status').textContent=error.message;}
}
load();
