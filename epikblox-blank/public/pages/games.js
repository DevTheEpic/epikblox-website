import {communityGameCard} from '/pages/community-game-card.js';
import {watchGameActivity,renderRating} from '/game-activity.js?v=1';
import {browse} from '/pages/classic-browse.js';
import {weightedGameOrder} from '/weighted-game-order.js?v=1';
try{
 const response=await fetch('/api/community-games');if(response.ok){const {games}=await response.json();for(const game of games)document.getElementById('game-list').append(communityGameCard(game));}
}catch(error){console.warn('Community games:',error.message);}
const cards=[...document.querySelectorAll('#game-list .Game')];
const modes={Featured:'Featured Games',Name:'Games A–Z'};
let featured=weightedGameOrder(cards,()=>({})),currentState;
function render(state){
  currentState=state;
  const ordered=state.m==='Name'?[...cards].sort((a,b)=>a.dataset.name.localeCompare(b.dataset.name)):featured;
  document.getElementById('game-list').append(...ordered);
  let total=0;
  for(const card of cards){card.hidden=!(card.dataset.name.toLowerCase().includes(state.q.trim().toLowerCase())&&(state.c==='all'||card.dataset.category===state.c));if(!card.hidden)total++;}
  document.getElementById('games-heading').textContent=modes[state.m];
  document.getElementById('game-count').textContent=total+' '+(total===1?'game':'games');
  document.getElementById('empty').hidden=total>0;
}
browse({m:modes,c:{all:'All Games',battle:'Battle',explore:'Exploration'}},render);

const stopActivity=watchGameActivity();addEventListener('pagehide',stopActivity,{once:true});
async function ratings(){
  const nodes=[...document.querySelectorAll('[data-rating-summary]')];
  try{const response=await fetch('/api/games/ratings',{cache:'no-store',signal:AbortSignal.timeout(15000)});if(!response.ok)throw new Error();const data=await response.json();const byId=new Map(data.games.map(game=>[game.id,game]));for(const node of nodes){const rating=byId.get(node.dataset.ratingSummary);if(rating)renderRating(node,rating.score);else node.textContent='Rating unavailable';}
   featured=weightedGameOrder(cards,card=>byId.get(card.querySelector('[data-rating-summary]')?.dataset.ratingSummary)||{});render(currentState);
  }
  catch{for(const node of nodes)node.textContent='Rating unavailable';}
}
ratings();
