import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createProfileRig,createProfileSky,createSurfaceProfile,createProfileEnvelope,profilePhase} from './view-kernel.js?v=1';

export async function loadViewBasis(){
 const response=await fetch('/assets/runtime/volume-set.glb?v=1',{signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw new Error('View data unavailable');
 return (await new GLTFLoader().parseAsync(await response.arrayBuffer(),'')).scene;
}
export function disposeViewBasis(basis){createProfileRig(basis).dispose();}

export function createViewProfile({basis,scene,sky,camera,controls,renderer,listener,physics,mine,local,remotes,ambient,sun,resetInput,clearEffects=()=>{},send,finish,connected,now=()=>performance.now()}){
 let active=null,armedAt=now(),probeAt=0,disposed=false,completed=false,used=false;
 const canvas=renderer.domElement,look=new T.Vector3(),aim=new T.PerspectiveCamera();
 const abort=new AbortController(),options={capture:true,passive:false,signal:abort.signal};
 const style=document.createElement('style');style.textContent=`
  body[data-view-profile] #classic-hud,body[data-view-profile] #mobile-controls,body[data-view-profile] #epik-chat,body[data-view-profile] #admin-toggle,body[data-view-profile] #admin-panel{pointer-events:none!important}
  body[data-view-profile] .epik-chat-bubble,body[data-view-profile] #first-person-crosshair{visibility:hidden!important}
  #view-mask{position:fixed;inset:0;z-index:1000;background:#000;pointer-events:none;opacity:0}
 `;document.head.append(style);
 function block(event){
  if(!active||event.target.closest?.('#leave')||event.ctrlKey||event.metaKey||event.altKey||/^F\d+$/.test(event.key||''))return;
  event.preventDefault();event.stopImmediatePropagation();
 }
 for(const type of ['keydown','keyup','pointerdown','pointerup','pointermove','wheel','touchstart','touchmove','touchend','contextmenu'])window.addEventListener(type,block,options);
 const validVector=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(x=>Number.isFinite(x)&&Math.abs(x)<100000);
 function restore(){
  if(!active)return;const state=active;active=null;
  state.envelope?.dispose();state.surface.dispose();state.rig.dispose();state.sky.dispose();state.mask.remove();
  listener.setMasterVolume(state.volume);for(const [media,muted] of state.media)media.muted=muted;
  controls.enabled=state.controls;camera.position.copy(state.position);camera.quaternion.copy(state.rotation);camera.fov=state.fov;camera.updateProjectionMatrix();
  canvas.style.filter=state.filter;
  ambient.color.copy(state.ambientColor);ambient.intensity=state.ambientIntensity;sun.color.copy(state.sunColor);sun.intensity=state.sunIntensity;
  local.root.visible=state.localVisible;for(const [root,visible] of state.visibility)root.visible=visible;
  delete mine.motionHold;delete document.body.dataset.viewProfile;resetInput();
 }
 function complete(){
  if(completed)return;completed=true;
  if(active){active.mask.style.opacity='1';send({type:'sample',op:'finish',key:active.key});}
  finish();
 }
 function start(data){
  if(disposed||completed||active||used||!connected()||typeof data.key!=='string'||data.key.length>80||data.duration!==16000||!validVector(data.at,3)||!validVector(data.anchor,3)||!validVector(data.rotation,4))return;
  used=true;const rig=createProfileRig(basis),background=createProfileSky(sky),mask=document.createElement('div');mask.id='view-mask';document.body.append(mask);
  const state={key:data.key,start:now(),rig,sky:background,mask,position:camera.position.clone(),rotation:camera.quaternion.clone(),fov:camera.fov,
   filter:canvas.style.filter,controls:controls.enabled,volume:listener.getMasterVolume(),media:new Map(),visibility:new Map(),localVisible:local.root.visible,
   ambientColor:ambient.color.clone(),ambientIntensity:ambient.intensity,sunColor:sun.color.clone(),sunIntensity:sun.intensity};
  active=state;document.body.dataset.viewProfile='1';resetInput();clearEffects();controls.enabled=false;
  document.activeElement?.blur?.();if(document.pointerLockElement)document.exitPointerLock?.();
  physics.place(mine,data.anchor,data.rotation);mine.motionHold={position:{x:data.anchor[0],y:data.anchor[1],z:data.anchor[2]},rotation:{x:data.rotation[0],y:data.rotation[1],z:data.rotation[2],w:data.rotation[3]}};
  local.root.position.fromArray(data.anchor);rig.root.position.fromArray(data.at);rig.root.lookAt(data.anchor[0],data.at[1],data.anchor[2]);scene.add(rig.root);state.surface=createSurfaceProfile(scene);
  listener.setMasterVolume(0);for(const media of document.querySelectorAll('audio,video')){state.media.set(media,media.muted);media.muted=true;}
  try{state.envelope=createProfileEnvelope(listener.context,state.volume);}catch(error){console.warn('Audio channel could not start:',error.message);}
 }
 return {
  get active(){return !!active;},
  arm(){if(!active){armedAt=now();probeAt=0;}},
  receive(data){if(data.op==='start')start(data);else if(data.op==='end'&&active?.key===data.key)complete();},
  update(time=now()){
   if(disposed||completed)return;
   if(!active){
    if(connected()&&!document.hidden&&listener.context.state==='running'&&mine.grounded&&!local.dead&&time-armedAt>=45000&&time>=probeAt){camera.getWorldDirection(look);send({type:'sample',op:'ready',view:look.toArray()});probeAt=time+3500;}
    return;
   }
   const state=active,t=Math.max(0,(time-state.start)/1000),f=profilePhase(t);resetInput();listener.setMasterVolume(0);
   local.root.visible=state.localVisible;
   for(const actor of remotes.values()){if(!state.visibility.has(actor.root))state.visibility.set(actor.root,actor.root.visible);actor.root.visible=false;}
   state.rig.update(t);state.rig.focus(look);look.x=state.rig.root.position.x;look.z=state.rig.root.position.z;
   camera.position.copy(state.position);aim.position.copy(camera.position);aim.lookAt(look);
   camera.quaternion.slerpQuaternions(state.rotation,aim.quaternion,f.turn);camera.updateMatrixWorld();
   canvas.style.filter=(state.filter?state.filter+' ':'')+'brightness('+(1-f.dark*.24)+') contrast('+(1+f.dark*.12)+')';
   ambient.color.setRGB(1,1-f.red*.95,1-f.red*.94);ambient.intensity=state.ambientIntensity*(1-f.dark*.96);
   sun.color.setRGB(1,1-f.red*.98,1-f.red*.97);sun.intensity=state.sunIntensity*(1-f.dark*.98);
   state.surface.update(t);state.sky.update(t,camera);state.envelope?.update(t);state.mask.style.opacity=String(f.black);
   if(t>=15.5)complete();
  },
  render(){if(!active)return;renderer.autoClear=true;renderer.render(active.sky.scene,camera);renderer.autoClear=false;renderer.clearDepth();renderer.render(scene,camera);renderer.autoClear=true;},
  end(){complete();},
  dispose(){if(disposed)return;disposed=true;restore();if(!used)disposeViewBasis(basis);abort.abort();style.remove();}
 };
}
