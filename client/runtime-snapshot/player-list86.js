import {isChatMuted,setChatMuted} from './chat-preferences86.js?v=86';
export function installPlayerList86(root){
 const doc=root.ownerDocument,win=doc.defaultView,list=root.querySelector('#player-list');if(!list)return ()=>{};
 const bar=doc.createElement('div');bar.className='epik-playerlist-title';
 const label=doc.createElement('strong');label.textContent='Players';const count=doc.createElement('span');count.className='epik-player-count';
 const close=doc.createElement('button');close.type='button';close.textContent='×';close.title='Hide player list';close.setAttribute('aria-label','Hide player list');close.onclick=()=>doc.getElementById('epik-players-topbar')?.click();bar.append(label,count,close);list.prepend(bar);
 const observer=new win.MutationObserver(render);let disposed=false;
 function render(){
  if(disposed)return;observer.disconnect();
  try{
   const rows=[...list.querySelectorAll('.pl-row')],next=String(rows.length);if(count.textContent!==next)count.textContent=next;
   for(const row of rows){
    const name=row.querySelector('.pl-name')?.textContent;if(!name)continue;row.dataset.self=String(name===list.querySelector('.pl-own-name')?.textContent);row.dataset.chatMuted=String(isChatMuted(name,doc));
    const player=row.querySelector('.pl-player');if(player&&!player.querySelector('.epik-list-avatar')){
     const img=doc.createElement('img');img.className='epik-list-avatar';img.src='/api/avatar-image?user='+encodeURIComponent(name)+'&view=headshot';img.alt='';img.width=28;img.height=28;img.loading='lazy';img.decoding='async';img.onerror=()=>{img.removeAttribute('src');img.classList.add('image-unavailable');};player.prepend(img);
    }
   }
   const popup=root.querySelector('.pl-popup'),name=popup?.querySelector('.pl-popup-title')?.textContent;
   if(popup&&!popup.hidden&&name&&name!==list.querySelector('.pl-own-name')?.textContent){
    let button=popup.querySelector('.epik-mute-player');if(!button){button=doc.createElement('button');button.type='button';button.className='epik-mute-player';popup.append(button);}
    button.textContent=isChatMuted(name,doc)?'Unmute Chat':'Mute Chat';button.setAttribute('aria-pressed',String(isChatMuted(name,doc)));button.onclick=()=>setChatMuted(name,!isChatMuted(name,doc),doc);
    for(const action of popup.querySelectorAll('button'))if(/unfriend/i.test(action.textContent))action.classList.add('epik-destructive-action');
    popup.style.left=Math.max(8,Math.min(win.innerWidth-208,list.getBoundingClientRect().left-204))+'px';
    popup.style.top=Math.max(40,Math.min(parseFloat(popup.style.top)||40,win.innerHeight-popup.getBoundingClientRect().height-8))+'px';
   }
  }finally{observer.observe(root,{childList:true,subtree:true});}
 }
 win.addEventListener('resize',render);doc.addEventListener('epik-chat-mute-change',render);render();
 return ()=>{win.removeEventListener('resize',render);disposed=true;observer.disconnect();doc.removeEventListener('epik-chat-mute-change',render);bar.remove();};
}
