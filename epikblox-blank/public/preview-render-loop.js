// Idle rotation needs fewer GPU frames than pointer-driven camera movement.
// Invalidations still draw on the next animation frame, even while locked.
export function createPreviewRenderLoop(draw,{continuous=()=>false,software=false,
 requestFrame=requestAnimationFrame,cancelFrame=cancelAnimationFrame,
 clock=()=>performance.now()}={}){
 let frame=0,disposed=false,suspended=false,drawing=false,dragging=false,dirty=false,last=clock();
 const cancel=()=>{cancelFrame(frame);frame=0;};
 function request(){
  if(disposed||suspended||drawing)return;
  dirty=true;
  if(!frame)frame=requestFrame(tick);
 }
 function tick(now){
  frame=0;if(disposed||suspended)return;
  const interval=software?100:dragging?1000/60:1000/30;
  if(!dirty&&now-last<interval-.5){frame=requestFrame(tick);return;}
  dirty=false;
  const dt=Math.min(Math.max(0,(now-last)/1000),.05);last=now;
  drawing=true;try{draw(dt);}finally{drawing=false;}
  if(continuous()&&!disposed&&!suspended){
   // Schedule after drawing so OrbitControls' change event cannot bypass the cap.
   frame=requestFrame(tick);
  }
 }
 return {invalidate:request,
  setDragging(value){dragging=!!value;request();},
  setSuspended(value){suspended=!!value;cancel();if(!suspended)request();},
  dispose(){disposed=true;cancel();}
 };
}
