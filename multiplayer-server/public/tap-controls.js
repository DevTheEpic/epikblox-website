export function attachTapControls(canvas,activate){
  const active=new Map();
  const controller=new AbortController();
  const options={capture:true,signal:controller.signal};
  canvas.addEventListener('pointerdown',event=>{
    if(event.pointerType==='mouse'){
      if(event.button===0)activate(event);
      return;
    }
    const touch={x:event.clientX,y:event.clientY,time:performance.now(),drag:false};
    active.set(event.pointerId,touch);
    if(active.size>1)for(const p of active.values())p.drag=true;
  },options);
  canvas.addEventListener('pointermove',event=>{
    const touch=active.get(event.pointerId);
    if(touch&&Math.hypot(event.clientX-touch.x,event.clientY-touch.y)>10)touch.drag=true;
  },options);
  canvas.addEventListener('pointerup',event=>{
    const touch=active.get(event.pointerId);active.delete(event.pointerId);
    if(touch&&!touch.drag&&performance.now()-touch.time<300&&Math.hypot(event.clientX-touch.x,event.clientY-touch.y)<=10)activate(event);
  },options);
  for(const name of ['pointercancel','lostpointercapture'])canvas.addEventListener(name,e=>active.delete(e.pointerId),options);
  addEventListener('blur',()=>active.clear(),options);
  return ()=>{controller.abort();active.clear();};
}
