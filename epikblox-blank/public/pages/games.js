import {browse} from '/pages/classic-browse.js';
const cards=[...document.querySelectorAll('#game-list .Game')];
const modes={Featured:'Featured Games',Name:'Games A–Z'};
browse({m:modes,c:{all:'All Games',battle:'Battle',explore:'Exploration'}},state=>{
  const ordered=state.m==='Name'?[...cards].sort((a,b)=>a.dataset.name.localeCompare(b.dataset.name)):cards;
  document.getElementById('game-list').append(...ordered);
  let total=0;
  for(const card of cards){card.hidden=!(card.dataset.name.toLowerCase().includes(state.q.trim().toLowerCase())&&(state.c==='all'||card.dataset.category===state.c));if(!card.hidden)total++;}
  document.getElementById('games-heading').textContent=modes[state.m];
  document.getElementById('game-count').textContent=total+' '+(total===1?'game':'games');
  document.getElementById('empty').hidden=total>0;
});
