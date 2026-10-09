// Three schedules the next animation frame only after its callback returns.
// Catch transient failures here so a loading render cannot silently kill play.
export function createGameRenderLoop(renderer,{onError=console.error,onFatal=()=>{}}={}){
  let callback=null,failures=0;
  function draw(now){
    if(!callback)return;
    try{callback(now);failures=0;}
    catch(error){
      try{renderer.setRenderTarget(null);renderer.autoClear=true;}catch{}
      if(++failures===1)try{onError(error);}catch{}
      if(failures===3){callback=null;try{onFatal(error);}catch{}}
    }
  }
  return {
    start(next){callback=next;failures=0;renderer.setAnimationLoop(null);renderer.setAnimationLoop(draw);},
    stop(){callback=null;renderer.setAnimationLoop(null);}
  };
}

export function enterPlayerCamera(camera,controls,player,headPoint){
  player.updateWorldMatrix(true,true);
  controls.target.copy(headPoint);player.localToWorld(controls.target);
  camera.up.set(0,1,0);
  camera.position.copy(controls.target);camera.position.y+=4;camera.position.z-=14;
  camera.lookAt(controls.target);camera.updateMatrixWorld();controls.update();
}
