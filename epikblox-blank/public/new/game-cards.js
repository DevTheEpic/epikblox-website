import {inNativeApp} from '/native-app.js';
export function communityGameCard(game,page=document){
 const card=page.getElementById('game-card-template').content.firstElementChild.cloneNode(true);card.dataset.name=game.name;card.dataset.category='explore';
 const link=card.querySelector('.game-card-link');link.href=game.url;
 const image=card.querySelector('.game-card-thumb');image.src=game.thumbnail;image.alt=game.name+' map';image.loading='lazy';
 card.querySelector('.game-card-name').textContent=game.name;
 const count=card.querySelector('[data-player-count]');count.dataset.playerCount=game.ratingId;count.textContent='Loading active players…';
 const vote=card.querySelector('[data-rating-summary]');vote.dataset.ratingSummary=game.ratingId;vote.setAttribute('aria-label','Rating unavailable');vote.querySelector('.vote-percentage').style.width='0';vote.querySelector('.vote-up-count').textContent='';vote.querySelector('.vote-down-count').textContent='';
 const footer=card.querySelector('.game-card-footer');footer.replaceChildren();const view=page.createElement('a');view.href=game.url;view.textContent='View game';footer.append(view,' · ');
 const play=page.createElement('a');play.href=inNativeApp()?game.playURL:"/download";play.textContent=inNativeApp()?'Play':'Get the app';footer.append(play);
 return card;
}
export function render2016Rating(node,rating){
 if(!node)return;
 const likes=Number.isSafeInteger(rating.likes)&&rating.likes>=0?rating.likes:0,dislikes=Number.isSafeInteger(rating.dislikes)&&rating.dislikes>=0?rating.dislikes:0,total=likes+dislikes;
 node.dataset.ratingState=total?'rated':'empty';
 node.querySelector('.vote-percentage').style.width=(total?100*likes/total:0)+'%';
 node.querySelector('.vote-up-count').textContent=String(likes);node.querySelector('.vote-down-count').textContent=String(dislikes);node.setAttribute('aria-label',likes+' likes, '+dislikes+' dislikes');
}
