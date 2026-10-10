export function watchGameActivity({document:page=document,EventSource:Source=EventSource,onCounts=()=>{}}={}) {
  const elements=[...page.querySelectorAll('[data-player-count]')];if(!elements.length)return ()=>{};
  let source=null,retry=null,stopped=false;
  const unavailable=()=>{for(const node of elements)node.textContent='Player count unavailable';};
  function connect(){
    if(source||page.hidden||stopped)return;
    retry=null;
    source=new Source('/api/games/live');
    source.onmessage=event=>{
      try{
        const data=JSON.parse(event.data);if(!Array.isArray(data.games))throw new Error();
        const counts=new Map();
        for(const game of data.games)if(typeof game.id==='string'&&Number.isSafeInteger(game.players)&&game.players>=0){const id=game.id.replace(/^community:([1-9][0-9]*):[1-9][0-9]*$/,'community-$1');counts.set(id,(counts.get(id)||0)+game.players);}
        for(const node of elements){const id=node.dataset.playerCount,count=counts.get(id)??(/^community-[1-9][0-9]*$/.test(id)?0:undefined);node.textContent=count===undefined?'Player count unavailable':count+' active '+(count===1?'player':'players');}
        onCounts(counts);
      }catch{unavailable();}
    };
    source.onerror=()=>{unavailable();pause();if(!page.hidden&&!stopped)retry=setTimeout(connect,3000);};
  }
  function pause(){clearTimeout(retry);retry=null;source?.close();source=null;}
  const visibility=()=>page.hidden?pause():connect();page.addEventListener('visibilitychange',visibility);connect();
  return ()=>{stopped=true;pause();page.removeEventListener('visibilitychange',visibility);};
}
export function ratingFace(score){return score===null?'neutral':score>=7?'happy':score>=4?'neutral':'sad';}
export function renderRating(node,score,{document:page=document}={}) {
  const image=page.createElement('img');image.src='/assets/classic-site/rating-'+ratingFace(score)+'.gif';image.width=image.height=20;image.alt='';
  const text=page.createElement('span');text.textContent=score===null?'Not rated yet':score+'/10';node.replaceChildren(image,' ',text);
}
