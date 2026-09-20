(() => {
  const root=document.getElementById('classic-loading');
  if(!root)return;
  const message=document.getElementById('classic-loading-message');
  const count=document.getElementById('classic-loading-count');
  const help=document.getElementById('classic-loading-help');
  const actions=document.getElementById('classic-loading-actions');
  let state='loading',watchdog;
  function blockKeys(event){
    if(!root.hidden&&!['Tab','Enter','Escape',' '].includes(event.key))event.stopImmediatePropagation();
  }
  addEventListener('keydown',blockKeys,true);
  function arm(){
    clearTimeout(watchdog);
    watchdog=setTimeout(()=>{
      if(state==='loading'){
        help.textContent='This is taking longer than expected. The game server may be starting. You can keep waiting, retry, or return to Games.';
        help.hidden=false;actions.hidden=false;
      }
    },25000);
  }
  document.getElementById('classic-loading-retry').addEventListener('click',()=>location.reload());
  window.epikLoading={
    get state(){return state;},
    stage(text){
      if(state==='error')return;
      const opening=root.hidden;
      state='loading';root.hidden=false;root.setAttribute('aria-busy','true');message.textContent=text;
      if(opening){help.hidden=true;actions.hidden=true;arm();}
    },
    count(bricks,connectors=0){
      count.textContent='Bricks: '+Math.max(0,Math.trunc(bricks))+'   Connectors: '+Math.max(0,Math.trunc(connectors));
    },
    world(){root.dataset.world='true';},
    ready(){
      if(state==='error')return;
      clearTimeout(watchdog);state='ready';root.hidden=true;root.setAttribute('aria-busy','false');
    },
    fail(text){
      clearTimeout(watchdog);state='error';root.hidden=false;root.setAttribute('aria-busy','false');
      message.textContent='Could not join the game';help.textContent=text;help.hidden=false;actions.hidden=false;
    }
  };
  arm();
  addEventListener('pagehide',()=>{clearTimeout(watchdog);removeEventListener('keydown',blockKeys,true);},{once:true});
})();
