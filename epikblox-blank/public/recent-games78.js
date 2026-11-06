export function renderRecentGames(list,games,page=document){
 list.replaceChildren();const seen=new Set(),prefix=page.location.pathname.startsWith('/new')?'/new':'';
 for(const game of Array.isArray(games)?games:[]){
  if(!game||typeof game.id!=='string'||seen.has(game.id)||typeof game.name!=='string'||!/^\/games\/[a-z0-9/-]+$/.test(game.url||'')||!/^\/(?:assets\/places\/|api\/community-games\/)/.test(game.thumbnail||''))continue;
  seen.add(game.id);if(seen.size>5)break;
  const card=page.createElement('li');card.className='list-item game-card';
  const link=page.createElement('a');link.className='game-card-link';link.href=prefix+game.url;
  const image=page.createElement('img');image.className='game-card-thumb';image.src=game.thumbnail;image.alt=game.name+' map';image.width=161;image.height=161;image.loading='lazy';image.decoding='async';
  const name=page.createElement('div');name.className='text-overflow game-card-name';name.textContent=game.name;name.title=game.name;
  link.append(image,name);card.append(link);list.append(card);
 }
 if(!list.children.length){const empty=page.createElement('li');empty.className='container-empty';empty.textContent='Games you play will appear here.';list.append(empty);}
}
export async function loadRecentGames(list,page=document,fetcher=fetch){
 if(!list)return;
 try{const response=await fetcher('/api/games/recent',{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error();renderRecentGames(list,(await response.json()).games,page);}
 catch{list.replaceChildren();const item=page.createElement('li');item.className='container-empty';item.textContent='Recent games could not load. ';const retry=page.createElement('button');retry.type='button';retry.className='btn-secondary-xs';retry.textContent='Retry';retry.addEventListener('click',()=>loadRecentGames(list,page,fetcher),{once:true});item.append(retry);list.append(item);}
}
if(typeof document!=='undefined'){
 const start=()=>loadRecentGames(document.getElementById('recent-games78'));
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
 addEventListener('pageshow',event=>{if(event.persisted)start();});
}
