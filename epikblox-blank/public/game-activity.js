export function watchGameActivity({document:page=document,EventSource:Source=EventSource}={}) {
  const elements=[...page.querySelectorAll('[data-player-count]')];if(!elements.length)return ()=>{};
  let source=null;
  const unavailable=()=>{for(const node of elements)node.textContent='Player count unavailable';};
  function connect(){
    if(source||page.hidden)return;
    source=new Source('/api/games/live');
    source.onmessage=event=>{
      try{
        const data=JSON.parse(event.data);if(!Array.isArray(data.games))throw new Error();
        const counts=new Map(data.games.filter(game=>typeof game.id==='string'&&Number.isSafeInteger(game.players)&&game.players>=0).map(game=>[game.id,game.players]));
        for(const node of elements){const count=counts.get(node.dataset.playerCount);node.textContent=count===undefined?'Player count unavailable':count+' active '+(count===1?'player':'players');}
      }catch{unavailable();}
    };
    source.onerror=unavailable;
  }
  function pause(){source?.close();source=null;}
  const visibility=()=>page.hidden?pause():connect();page.addEventListener('visibilitychange',visibility);connect();
  return ()=>{pause();page.removeEventListener('visibilitychange',visibility);};
}
export function ratingFace(score){return score===null?'neutral':score>=7?'happy':score>=4?'neutral':'sad';}
export function renderRating(node,score,{document:page=document}={}) {
  const image=page.createElement('img');image.src='/assets/classic-site/rating-'+ratingFace(score)+'.gif';image.width=image.height=20;image.alt='';
  const text=page.createElement('span');text.textContent=score===null?'Not rated yet':score+'/10';node.replaceChildren(image,' ',text);
}
