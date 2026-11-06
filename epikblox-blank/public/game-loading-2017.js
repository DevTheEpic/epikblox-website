// Browser adaptation of Roblox's 2017-08-07 LoadingScript.lua. The original
// editable source and its commit are retained in reference/roblox-2017.
import {gameById} from '/game-definitions.js';
import {fallbackGameOwner,resolveGameOwner} from './game-owner76.js?v=76';
const panel=document.getElementById('classic-loading-panel');
if(panel&&!panel.querySelector('.loading-place-title')){
 const make=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;if(text)n.textContent=text;return n;};
 const gameId=document.body.dataset.game||'crossroads',community=document.body.dataset.community,game=gameById(gameId);
 const title=community?document.title.replace(/\s*[–—-]\s*EpikBlox$/gi,'').trim():game?.name||'EpikBlox';
 const image=make('img','loading-place-image');image.alt=title;image.width=400;image.height=225;
 image.src=community?'/api/community-games/'+community+'/thumbnail':'/assets/places/'+gameId+'.png';image.addEventListener('error',()=>image.hidden=true,{once:true});
 const owner=community&&document.body.dataset.creator?{creator:document.body.dataset.creator,creatorId:null}:fallbackGameOwner();
 const name=make('h2','loading-place-title',title),byline=make('p','loading-place-byline','By '+owner.creator);
 // The user requested removal of the Roblox loading logo. Progress text and
 // engine-owned loading events remain the visible loading indication.
 panel.prepend(image,name,byline);
 void resolveGameOwner(community?'community-'+community:gameId,owner).then(data=>{if(byline.isConnected)byline.textContent='By '+data.creator;});
}

const exit=document.getElementById('classic-loading-exit');
if(exit){exit.setAttribute('data-no-icons','');exit.classList.remove('with-control-icon');exit.removeAttribute('data-control-icon');exit.style.removeProperty('--control-icon');exit.textContent='×';exit.setAttribute('aria-label','Cancel joining game');exit.title='Cancel joining game';}

// Remove the earlier logo if an older cached adapter ran before this version.
for(const logo of document.querySelectorAll('#classic-loading .loading-spinner'))logo.remove();
