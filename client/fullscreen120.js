export function installFullscreenSetting120(doc,button,note){
 const win=doc.defaultView,native=win.epikFullscreen;let disposed=false,unsubscribe=()=>{};
 const render=value=>{if(disposed)return;button.textContent=value?'Exit Fullscreen (F11)':'Fullscreen (F11)';button.setAttribute('aria-pressed',String(!!value));};
 const failure=error=>{if(!disposed)note.textContent=error?.message||'Fullscreen could not be changed.';};
 button.setAttribute('data-epik-fullscreen','');button.disabled=!native&&!doc.documentElement.requestFullscreen;
 const sync=()=>native?native.state().then(render).catch(failure):render(!!doc.fullscreenElement);
 button.onclick=async()=>{button.disabled=true;note.textContent='';try{if(native)render(await native.toggle());else{if(doc.fullscreenElement)await doc.exitFullscreen();else await doc.documentElement.requestFullscreen();render(!!doc.fullscreenElement);}}catch(error){failure(error);}finally{if(!disposed)button.disabled=false;}};
 if(native)unsubscribe=native.subscribe(render);else doc.addEventListener('fullscreenchange',sync);
 const cleanup=()=>{if(disposed)return;disposed=true;unsubscribe();doc.removeEventListener('fullscreenchange',sync);observer.disconnect();win.removeEventListener('pagehide',cleanup);};
 const observer=new win.MutationObserver(()=>{if(!button.isConnected)cleanup();});
 queueMicrotask(()=>{if(button.isConnected)observer.observe(doc.body,{childList:true,subtree:true});else cleanup();});sync();
 win.addEventListener('pagehide',cleanup,{once:true});
}
