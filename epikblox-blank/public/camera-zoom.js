import {zoomDistance} from './first-person.js?v=1';

export function attachCameraZoom(canvas,camera,controls) {
  const doc=canvas.ownerDocument,view=doc.defaultView;
  const controller=new AbortController();
  const options={capture:true,passive:false,signal:controller.signal};
  const offset=camera.position.clone();
  const touches=new Map();
  let previousGap=0;

  function zoom(factor) {
    if(!controls.enabled||!Number.isFinite(factor)||factor<=0||factor===1)return;
    offset.copy(camera.position).sub(controls.target);
    const distance=zoomDistance(offset.length(),factor,controls.minDistance,controls.maxDistance);
    if(offset.lengthSq()<0.000001)offset.set(0,0,-1);
    camera.position.copy(controls.target).add(offset.setLength(distance));
    controls.update();
  }

  // Pointer lock can send wheel events to the document instead of the canvas.
  doc.addEventListener('wheel',event=>{
    if(!controls.enabled||(event.target!==canvas&&doc.pointerLockElement!==canvas))return;
    if(!Number.isFinite(event.deltaY))return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const units=event.deltaMode===1?16:event.deltaMode===2?view.innerHeight:1;
    zoom(Math.exp(Math.max(-500,Math.min(500,event.deltaY*units))*0.0015));
  },options);

  function gap() {
    if(touches.size!==2)return 0;
    const [a,b]=touches.values();
    return Math.hypot(a.x-b.x,a.y-b.y);
  }

  canvas.addEventListener('pointerdown',event=>{
    if(event.pointerType!=='touch'||!controls.enabled)return;
    touches.set(event.pointerId,{x:event.clientX,y:event.clientY});
    previousGap=gap();
  },options);

  canvas.addEventListener('pointermove',event=>{
    const point=touches.get(event.pointerId);
    if(!point)return;
    point.x=event.clientX;point.y=event.clientY;
    const nextGap=gap();
    if(previousGap>0&&nextGap>0) {
      event.preventDefault();
      // Spreading fingers moves closer; pinching them together moves away.
      zoom(previousGap/nextGap);
    }
    previousGap=nextGap;
  },options);

  const removeTouch=event=>{touches.delete(event.pointerId);previousGap=gap();};
  for(const name of ['pointerup','pointercancel','lostpointercapture']) {
    view.addEventListener(name,removeTouch,options);
  }
  const reset=()=>{touches.clear();previousGap=0;};
  view.addEventListener('blur',reset,options);
  doc.addEventListener('visibilitychange',reset,options);
  return ()=>{controller.abort();reset();};
}
