import {Spherical,Vector3} from 'three';

// Pointerdown only fires for the first pressed mouse button. Mousedown also
// covers RMB pressed while a tool's left button is already held. Mousemove is
// the single rotation stream in both captured and pointer-locked modes.
export function attachRightDrag100(canvas,camera,controls,{isFirstPerson=()=>false,lookScale=.6,onHold=()=>{},onRelease=()=>{}}={}){
 const doc=canvas.ownerDocument,win=doc.defaultView,abort=new win.AbortController(),events={capture:true,signal:abort.signal};
 const offset=new Vector3(),orbit=new Spherical();
 let held=false,hadLock=false,mouseId=null,capturedId=null,lastX=0,lastY=0,disposed=false;
 function exitLock(){try{doc.exitPointerLock?.();}catch{}}
 function stop(){
  hadLock=false;if(!held)return;held=false;
  const id=capturedId;capturedId=null;
  try{if(id!==null&&canvas.hasPointerCapture?.(id))canvas.releasePointerCapture(id);}catch{}
  onRelease();if(doc.pointerLockElement===canvas&&!isFirstPerson())exitLock();
  controls.dispatchEvent({type:'end'});
 }
 function requestLock(){if(doc.pointerLockElement===canvas)return;try{canvas.requestPointerLock?.()?.catch(()=>{});}catch{}}
 function begin(event){
  if(disposed||!controls.enabled)return;
  event.stopImmediatePropagation();if(held)return;
  held=true;lastX=event.clientX;lastY=event.clientY;
  onHold(lastX,lastY);
  try{if(mouseId!==null){canvas.setPointerCapture?.(mouseId);capturedId=mouseId;}}catch{}
  controls.dispatchEvent({type:'start'});requestLock();
 }
 canvas.addEventListener('pointerdown',event=>{
  if(event.pointerType!=='mouse')return;mouseId=event.pointerId;
  if(event.button===2)begin(event);
  else if(controls.enabled&&isFirstPerson())requestLock();
 },events);
 canvas.addEventListener('mousedown',event=>{if(event.button===2)begin(event);},events);
 win.addEventListener('mousemove',event=>{
  if(!controls.enabled){stop();return;}
  const locked=doc.pointerLockElement===canvas;
  if(!held&&!locked)return;
  const firstPerson=isFirstPerson();
  if(held){if(!(event.buttons&2)){
   // Chromium can emit buttonless cursor-warp moves while locked, including
   // before pointerlockchange arrives. These are not releases or user turns.
   // Actual mouseup, cancellation and focus loss still stop immediately.
   if(locked)return;
   stop();return;
  }}
  else if(!firstPerson)return;
  const dx=locked?event.movementX:event.clientX-lastX,dy=locked?event.movementY:event.clientY-lastY;
  lastX=event.clientX;lastY=event.clientY;
  if(!controls.enableRotate||!Number.isFinite(dx)||!Number.isFinite(dy)||!dx&&!dy)return;
  orbit.setFromVector3(offset.copy(camera.position).sub(controls.target));
  const speed=2*Math.PI*controls.rotateSpeed*(firstPerson?lookScale:1)/Math.max(1,canvas.clientHeight);
  const minPhi=firstPerson?Math.max(controls.minPolarAngle,.09):controls.minPolarAngle,maxPhi=firstPerson?Math.min(controls.maxPolarAngle,Math.PI-.09):controls.maxPolarAngle;
  orbit.theta-=dx*speed;orbit.phi=Math.max(minPhi,Math.min(maxPhi,orbit.phi-dy*speed));orbit.makeSafe();
  camera.position.copy(controls.target).add(offset.setFromSpherical(orbit));controls.update();
 },events);
 win.addEventListener('mouseup',event=>{if(event.button===2)stop();},events);
 win.addEventListener('pointerup',event=>{if(event.pointerType==='mouse'&&event.button===2)stop();},events);
 win.addEventListener('pointercancel',event=>{if(event.pointerType==='mouse'&&event.pointerId===mouseId)stop();},events);
 win.addEventListener('blur',stop,events);
 win.addEventListener('keydown',event=>{if(event.code==='Escape')stop();},events);
 doc.addEventListener('visibilitychange',()=>{if(doc.hidden)stop();},events);
 doc.addEventListener('pointerlockchange',()=>{
  const locked=doc.pointerLockElement===canvas;
  if(locked&&!held&&!isFirstPerson())exitLock();
  else if(hadLock&&!locked)stop();
  hadLock=locked&&held;
 },events);
 canvas.addEventListener('contextmenu',event=>event.preventDefault(),events);
 const onChange=()=>{if(!controls.enabled)stop();else if(!held&&doc.pointerLockElement===canvas&&!isFirstPerson())exitLock();};
 controls.addEventListener('change',onChange);
 return ()=>{if(disposed)return;disposed=true;stop();abort.abort();controls.removeEventListener('change',onChange);};
}
