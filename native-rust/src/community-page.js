// Hydrate the website's community-game template from its existing public API.
try{
 const id=location.pathname.match(/\/games\/(?:community\/)?([0-9]+|[a-f0-9-]{36})/)?.[1];
 if(!id)throw Error('Invalid game address.');
 const response=await fetch('/api/community-games/'+id,{credentials:'same-origin',cache:'no-store'}),game=await response.json();
 if(!response.ok)throw Error(game.error||'The game could not load.');
 document.title=game.name+' – EpikBlox';document.getElementById('game-title').textContent=game.name;
 const image=document.querySelector('#Thumbnail_Place img');if(image){image.src=game.thumbnail;image.alt=game.name;}
 const play=document.querySelector('[data-play-button]');play.href=game.playURL;
 const panel=document.getElementById('game-rating');panel.dataset.game=game.ratingId;
 document.querySelectorAll('[data-player-count]').forEach(n=>n.dataset.playerCount=game.ratingId);
 const fields=document.querySelectorAll('#Summary dd');if(fields[0])fields[0].textContent=game.name;if(fields[3])fields[3].textContent=game.creator;
 await import('/new/client/pages/game.js');
}catch(error){document.getElementById('game-title').textContent=error.message;document.querySelector('[data-play-button]')?.remove();}
