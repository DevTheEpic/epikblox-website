import {Vector3,Spherical} from 'three';

export function createClassicCameraControls({root,canvas,camera,controls,settings,blocked=()=>false,resetInput=()=>{},notify=()=>{}}){
 const doc=root.ownerDocument,win=doc.defaultView,abort=new win.AbortController(),events={signal:abort.signal};
 const bar=doc.createElement('div');bar.id='classic-camera-controls';bar.setAttribute('aria-label','Camera controls');root.append(bar);
 const offset=new Vector3(),right=new Vector3(),orbit=new Spherical();let requested=false,disposed=false;
 function adjust(zoom,tilt){
  if(blocked())return;orbit.setFromVector3(offset.copy(camera.position).sub(controls.target));
  if(zoom)orbit.radius=Math.max(controls.minDistance,Math.min(controls.maxDistance,orbit.radius*zoom));
  if(tilt)orbit.phi=Math.max(.09,Math.min(Math.PI-.09,orbit.phi+tilt));
  orbit.makeSafe();camera.position.copy(controls.target).add(offset.setFromSpherical(orbit));controls.update();
 }
 for(const [name,label,zoom,tilt]of [['CameraZoomIn','Zoom in',.8,0],['CameraZoomOut','Zoom out',1.25,0],['CameraTiltUp','Tilt camera up',0,-.15],['CameraTiltDown','Tilt camera down',0,.15]]){
  const button=doc.createElement('button');button.type='button';button.title=label;button.setAttribute('aria-label',label);const img=doc.createElement('img');img.src='/assets/ui-2013/'+name+'.png';img.alt='';button.append(img);button.onclick=()=>adjust(zoom,tilt);bar.append(button);
 }
 const lock=doc.createElement('button');lock.id='classic-mouse-lock';lock.type='button';root.querySelector('#classic-menu-dock').append(lock);
 const enabled=()=>settings.value.controlMode==='Mouse Lock Switch';
 const locked=()=>requested&&doc.pointerLockElement===canvas;
 function paint(){lock.hidden=!enabled()||win.matchMedia?.('(pointer:coarse)').matches;lock.dataset.locked=String(locked());lock.setAttribute('aria-pressed',String(locked()));lock.setAttribute('aria-label',locked()?'Unlock Mouse (Shift)':'Lock Mouse (Shift)');lock.title=lock.getAttribute('aria-label');}
 function release(){requested=false;if(doc.pointerLockElement===canvas)doc.exitPointerLock?.();paint();}
 async function toggle(){
  if(blocked()||!enabled())return;
  if(locked()){release();return;}
  resetInput();requested=true;
  try{if(!canvas.requestPointerLock)throw Error('Mouse lock is unavailable in this browser.');await canvas.requestPointerLock();if(disposed||blocked()){release();return;}paint();}
  catch(error){requested=false;paint();notify('Mouse Lock',error.message||'Your browser did not allow mouse lock.');}
 }
 lock.onclick=toggle;
 doc.addEventListener('pointerlockchange',()=>{if(doc.pointerLockElement!==canvas)requested=false;paint();},events);
 doc.addEventListener('pointerlockerror',()=>{requested=false;paint();},events);
 win.addEventListener('blur',release,events);
 const editable=e=>e.target.closest?.('input,textarea,select,[contenteditable="true"]');
 win.addEventListener('keydown',e=>{
  if(blocked()||e.defaultPrevented||editable(e)||e.ctrlKey||e.metaKey||e.altKey||e.repeat)return;
  if(e.key==='Shift'&&enabled()){e.preventDefault();toggle();}
  if(e.code==='KeyI'||e.code==='KeyO'){e.preventDefault();adjust(e.code==='KeyI'?.8:1.25,0);}
 },events);
 const unsubscribe=settings.subscribe((value,key)=>{if(key==='controlMode'){if(!enabled())release();paint();}});paint();
 return{get wantsLock(){return requested;},get locked(){return locked();},release,
  offsetTarget(target){if(!locked()||camera.position.distanceTo(controls.target)<1)return;camera.getWorldDirection(right);right.cross(camera.up).normalize();target.addScaledVector(right,1.75);},
  destroy(){disposed=true;release();unsubscribe();abort.abort();bar.remove();lock.remove();}
 };
}
