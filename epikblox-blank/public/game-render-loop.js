// Three schedules the next animation frame only after its callback returns.
// Catch transient failures here so a loading render cannot silently kill play.
export function createGameRenderLoop(renderer,{onError=console.error,onFatal=()=>{},maxFPS=60,backgroundFPS=15,document:page=globalThis.document,window:surface=globalThis.window}={}){
  let callback=null,failures=0,lastDraw=null,listening=false;
  const foregroundInterval=1000/Math.max(1,maxFPS),backgroundInterval=1000/Math.max(1,backgroundFPS);
  function visibility(){lastDraw=null;renderer.setAnimationLoop(callback&&!page?.hidden?draw:null);}
  function detach(){if(!listening)return;listening=false;page?.removeEventListener('visibilitychange',visibility);surface?.removeEventListener('focus',resetClock);surface?.removeEventListener('blur',resetClock);}
  function resetClock(){lastDraw=null;}
  function draw(now){
    if(!callback||page?.hidden)return;
    // Physics keeps its fixed-step accumulator in the caller. Bound expensive
    // scene/UI work on high-refresh displays without changing simulation speed.
    const interval=page?.hasFocus?.()===false?backgroundInterval:foregroundInterval;
    const elapsed=lastDraw===null?interval:now-lastDraw;
    if(elapsed+.001<interval)return;
    lastDraw=lastDraw===null?now:lastDraw+Math.max(1,Math.floor((elapsed+.001)/interval))*interval;
    try{callback(now);failures=0;}
    catch(error){
      try{renderer.setRenderTarget(null);renderer.autoClear=true;}catch{}
      if(++failures===1)try{onError(error);}catch{}
      if(failures===3){callback=null;detach();queueMicrotask(()=>{if(!callback)renderer.setAnimationLoop(null);});try{onFatal(error);}catch{}}
    }
  }
  return {
    start(next){callback=next;failures=0;lastDraw=null;if(!listening){listening=true;page?.addEventListener('visibilitychange',visibility);surface?.addEventListener('focus',resetClock);surface?.addEventListener('blur',resetClock);}renderer.setAnimationLoop(null);visibility();},
    stop(){callback=null;lastDraw=null;renderer.setAnimationLoop(null);detach();}
  };
}

export function enterPlayerCamera(camera,controls,player,headPoint){
  player.updateWorldMatrix(true,true);
  controls.target.copy(headPoint);player.localToWorld(controls.target);
  camera.up.set(0,1,0);
  camera.position.copy(controls.target);camera.position.y+=4;camera.position.z-=14;
  camera.lookAt(controls.target);camera.updateMatrixWorld();controls.update();
}
