export function bindGameLifecycle({target=window,disconnect,reload=()=>location.reload()}){
 const shown=event=>{if(event.persisted)reload();};
 target.addEventListener('pagehide',disconnect);
 target.addEventListener('pageshow',shown);
 return ()=>{target.removeEventListener('pagehide',disconnect);target.removeEventListener('pageshow',shown);};
}
