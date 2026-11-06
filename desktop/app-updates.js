(() => {
 const api=window.epikAppUpdates;
 if(!api||document.documentElement.dataset.epikApp!=='desktop')return;
 const online=()=>api.check().catch(()=>{});
 window.addEventListener('online',online);
 window.addEventListener('pagehide',()=>window.removeEventListener('online',online),{once:true});
 const start=()=>{
  if(!/^\/(?:new\/)?account(?:\/|$)/.test(location.pathname)||document.getElementById('app-update-check'))return;
  const host=document.getElementById('settings-account');if(!host)return;
  const box=document.createElement('section');box.className='settings-card app-update-settings';box.setAttribute('aria-labelledby','app-update-title');
  const title=document.createElement('h3');title.id='app-update-title';title.textContent='App updates';
  const description=document.createElement('p');description.textContent='Epikblox checks automatically at startup, every 15 minutes, and when your connection returns.';
  const label=document.createElement('p');label.id='app-update-status';label.setAttribute('role','status');
  const retry=document.createElement('button');retry.type='button';retry.id='app-update-check';retry.className='settings-action';retry.textContent='Check for updates';
  box.append(title,description,label,retry);host.append(box);
  let phase='idle';
  const render=state=>{if(!state)return;phase=state.phase;label.textContent='Epikblox '+state.version+' · '+state.message;retry.disabled=['checking','downloading','installing'].includes(phase);retry.textContent=phase==='error'?'Retry update':phase==='ready'?'Install update':'Check for updates';};
  retry.onclick=()=>{retry.disabled=true;(phase==='ready'?api.install():api.check()).then(()=>api.state()).then(render).catch(()=>{retry.disabled=false;label.textContent='Could not check for updates. Try again when connected.';});};
  const unsubscribe=api.subscribe(render);window.addEventListener('pagehide',unsubscribe,{once:true});
  api.state().then(render).catch(()=>{});
 };
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
