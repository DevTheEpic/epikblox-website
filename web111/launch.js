// Website launch UI only. No account token or password is placed in a link.
const official=new Set(['crossroads','test','doomspire','fencing','midnight-sword-fight','speeding-wall','moon-falling','terrian-test','teapots-of-doom']);
export function launchLink111(value,base){
 try{const u=new URL(value,base),origin=new URL(base).origin;if(u.origin!==origin)return null;
  const p=u.pathname.replace(/^\/new(?=\/)/,'');
  if(/^\/build(?:\/|\/index.html)?$/.test(p)){
   const game=u.searchParams.get('game');if(u.searchParams.getAll('game').length>1||game&&!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(game))return null;
   return 'epikblox://build'+(game?'?'+new URLSearchParams({game}):'');
  }
  const community=/^\/play\/community\/([1-9][0-9]{0,14})(?:\/[^/]+)?\/?$/.exec(p),match=/^\/play\/([^/]+)\/?$/.exec(p);
  const game=community?'community:'+community[1]:match&&official.has(match[1])?match[1]:null;if(!game)return null;
  const server=u.searchParams.get('serverId');if(u.searchParams.getAll('serverId').length>1||server&&!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(server))return null;
  return 'epikblox://play?'+new URLSearchParams({game,...(server?{serverId:server}:{})});
 }catch{return null;}
}
export function installLaunch111(doc=document,win=window){
 if(/EpikbloxApp\/(Desktop|Android)\//.test(win.navigator.userAgent))return ()=>{};
 function update(){for(const link of doc.querySelectorAll('a[href]')){const target=launchLink111(link.getAttribute('href'),win.location.href);if(!target)continue;link.dataset.epikLaunch=target;if(link.matches('[data-play-button],.classic-play')){if(link.textContent!=='Play')link.textContent='Play';link.setAttribute('aria-label','Play in EpikBlox Client');link.title='Play in EpikBlox Client';}}}
 function click(event){const link=event.target.closest?.('a[data-epik-launch],a[href^="/play/"],a[href^="/new/play/"]');if(!link||event.button>0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;const target=launchLink111(link.getAttribute('href'),win.location.href);if(!target)return;event.preventDefault();event.stopImmediatePropagation();win.location.assign(target);}
 update();doc.addEventListener('click',click,true);const observer=new win.MutationObserver(update);observer.observe(doc.body,{childList:true,subtree:true});
 return ()=>{observer.disconnect();doc.removeEventListener('click',click,true);};
}
if(typeof document!=='undefined')document.readyState==='loading'?document.addEventListener('DOMContentLoaded',()=>installLaunch111(),{once:true}):installLaunch111();
