import {Spherical,Vector3} from 'three';

export function attachRightDragCamera(canvas,camera,controls,{isFirstPerson=()=>false,lookScale=0.6,onHold=()=>{},onRelease=()=>{}}={}) {
  const doc=canvas.ownerDocument,view=doc.defaultView;
  const controller=new (view.AbortController||AbortController)();
  const options={capture:true,signal:controller.signal};
  const offset=new Vector3(),orbit=new Spherical();
  let held=false,hadLock=false,pointerId=null,lastX=0,lastY=0,lockSource=null;

  function stop() {
    hadLock=false;lockSource=null;
    if(!held)return;
    held=false;
    onRelease();
    if(pointerId!==null&&canvas.hasPointerCapture(pointerId))canvas.releasePointerCapture(pointerId);
    pointerId=null;
    if(doc.pointerLockElement===canvas&&!isFirstPerson())doc.exitPointerLock();
    controls.dispatchEvent({type:'end'});
  }

  canvas.addEventListener('pointerdown',event=>{
    if(event.pointerType!=='mouse'||event.button!==2||!controls.enabled)return;
    event.stopImmediatePropagation();
    held=true;pointerId=event.pointerId;lastX=event.clientX;lastY=event.clientY;
    onHold(lastX,lastY);
    canvas.setPointerCapture(pointerId);
    controls.dispatchEvent({type:'start'});
    try{canvas.requestPointerLock?.()?.catch(()=>{});}catch{}
  },options);

  canvas.addEventListener('pointerdown',event=>{
    if(event.pointerType!=='mouse'||event.button===2||!controls.enabled||!isFirstPerson())return;
    if(doc.pointerLockElement!==canvas)try{canvas.requestPointerLock?.()?.catch(()=>{});}catch{}
  },options);

  function move(event) {
    if(!controls.enabled){stop();return;}
    const locked=doc.pointerLockElement===canvas;
    if(!held&&!locked)return;
    const firstPerson=isFirstPerson();
    if(held) {
      if(!(event.buttons&2)){stop();return;}
    } else if(!firstPerson)return;
    const dx=locked?event.movementX:event.clientX-lastX;
    const dy=locked?event.movementY:event.clientY-lastY;
    lastX=event.clientX;lastY=event.clientY;
    if(!controls.enableRotate)return;
    orbit.setFromVector3(offset.copy(camera.position).sub(controls.target));
    const speed=2*Math.PI*controls.rotateSpeed*(firstPerson?lookScale:1)/Math.max(1,canvas.clientHeight);
    const minPhi=firstPerson?Math.max(controls.minPolarAngle,0.09):controls.minPolarAngle;
    const maxPhi=firstPerson?Math.min(controls.maxPolarAngle,Math.PI-0.09):controls.maxPolarAngle;
    orbit.theta-=dx*speed;
    orbit.phi=Math.max(minPhi,Math.min(maxPhi,orbit.phi-dy*speed));
    orbit.makeSafe();
    camera.position.copy(controls.target).add(offset.setFromSpherical(orbit));
    controls.update();
  }
  function onMove(type,event) {
    if(doc.pointerLockElement===canvas) {
      if(!event.movementX&&!event.movementY)return;
      lockSource=lockSource||type;
      if(lockSource!==type)return;
    } else if(type!=='pointermove')return;
    move(event);
  }
  view.addEventListener('pointermove',event=>onMove('pointermove',event),options);
  view.addEventListener('mousemove',event=>onMove('mousemove',event),options);

  view.addEventListener('pointerup',event=>{if(event.button===2)stop();},options);
  view.addEventListener('mouseup',event=>{if(event.button===2)stop();},options);
  view.addEventListener('pointercancel',stop,options);
  view.addEventListener('blur',stop,options);
  view.addEventListener('keydown',event=>{if(event.code==='Escape')stop();},options);
  doc.addEventListener('visibilitychange',()=>{if(doc.hidden)stop();},options);
  doc.addEventListener('pointerlockchange',()=>{
    const locked=doc.pointerLockElement===canvas;
    lockSource=null;
    if(locked&&!held&&!isFirstPerson())doc.exitPointerLock();
    else if(hadLock&&!locked)stop();
    hadLock=locked&&held;
  },options);
  canvas.addEventListener('contextmenu',event=>event.preventDefault(),options);

  const onChange=()=>{if(!held&&doc.pointerLockElement===canvas&&!isFirstPerson())doc.exitPointerLock();};
  controls.addEventListener('change',onChange);

  return ()=>{stop();controller.abort();controls.removeEventListener('change',onChange);};
}
