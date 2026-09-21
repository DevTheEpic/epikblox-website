import * as T from 'three';
import {createSampleRig,createSampleSky,createSampleEnvelope,samplePhase} from './sample-kernel.js?v=1';

export function createRenderSampling({scene,sky,camera,controls,renderer,listener,physics,mine,local,remotes,ambient,sun,resetInput,clearEffects=()=>{},send,finish,connected,now=()=>performance.now()}){
 let active=null,armedAt=now(),probeAt=0,disposed=false,completed=false;
 const canvas=renderer.domElement,look=new T.Vector3(),aim=new T.PerspectiveCamera();
 const abort=new AbortController(),options={capture:true,passive:false,signal:abort.signal};
 const style=document.createElement('style');style.textContent=`
  body[data-sampling] #classic-hud,body[data-sampling] #mobile-controls,body[data-sampling] #epik-chat,body[data-sampling] #epik-chat-log,body[data-sampling] .epik-chat-bubble,body[data-sampling] #place-hint,body[data-sampling] #admin-toggle,body[data-sampling] #admin-panel,body[data-sampling] #first-person-crosshair{visibility:hidden!important;pointer-events:none!important}
  #sample-mask{position:fixed;inset:0;z-index:1000;background:#000;pointer-events:none;opacity:0}
  body[data-sampling] canvas{image-rendering:pixelated!important}
 `;document.head.append(style);
 function block(event){
  if(!active||event.target.closest?.('#leave')||event.ctrlKey||event.metaKey||event.altKey||/^F\d+$/.test(event.key||''))return;
  event.preventDefault();event.stopImmediatePropagation();
 }
 for(const type of ['keydown','keyup','pointerdown','pointerup','pointermove','wheel','touchstart','touchmove','touchend','contextmenu'])window.addEventListener(type,block,options);
 const validVector=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(x=>Number.isFinite(x)&&Math.abs(x)<100000);
 function restore(){
  if(!active)return;const state=active;active=null;
  state.envelope?.dispose();state.rig.dispose();state.sky.dispose();state.mask.remove();
  listener.setMasterVolume(state.volume);for(const [media,muted] of state.media)media.muted=muted;
  controls.enabled=state.controls;camera.position.copy(state.position);camera.quaternion.copy(state.rotation);camera.fov=state.fov;camera.updateProjectionMatrix();
  renderer.setPixelRatio(state.ratio);canvas.style.filter=state.filter;canvas.style.imageRendering=state.imageRendering;
  ambient.color.copy(state.ambientColor);ambient.intensity=state.ambientIntensity;sun.color.copy(state.sunColor);sun.intensity=state.sunIntensity;
  for(const [root,visible] of state.visibility)root.visible=visible;
  delete mine.motionHold;delete document.body.dataset.sampling;resetInput();
 }
 function complete(){
  if(completed)return;completed=true;
  if(active){active.mask.style.opacity='1';send({type:'sample',op:'finish',key:active.key});}
  finish();
 }
 function start(data){
  if(disposed||completed||active||!connected()||typeof data.key!=='string'||data.key.length>80||data.duration!==16000||!validVector(data.at,3)||!validVector(data.anchor,3)||!validVector(data.rotation,4))return;
  const rig=createSampleRig(),background=createSampleSky(sky),mask=document.createElement('div');mask.id='sample-mask';document.body.append(mask);
  const state={key:data.key,start:now(),rig,sky:background,mask,position:camera.position.clone(),rotation:camera.quaternion.clone(),fov:camera.fov,
   ratio:renderer.getPixelRatio(),filter:canvas.style.filter,imageRendering:canvas.style.imageRendering,controls:controls.enabled,volume:listener.getMasterVolume(),media:new Map(),visibility:new Map(),
   ambientColor:ambient.color.clone(),ambientIntensity:ambient.intensity,sunColor:sun.color.clone(),sunIntensity:sun.intensity};
  active=state;document.body.dataset.sampling='1';resetInput();clearEffects();controls.enabled=false;
  document.activeElement?.blur?.();if(document.pointerLockElement)document.exitPointerLock?.();
  physics.place(mine,data.anchor,data.rotation);mine.motionHold={position:{x:data.anchor[0],y:data.anchor[1],z:data.anchor[2]},rotation:{x:data.rotation[0],y:data.rotation[1],z:data.rotation[2],w:data.rotation[3]}};
  local.root.position.fromArray(data.anchor);rig.root.position.fromArray(data.at);rig.root.lookAt(data.anchor[0],data.at[1],data.anchor[2]);scene.add(rig.root);
  listener.setMasterVolume(0);for(const media of document.querySelectorAll('audio,video')){state.media.set(media,media.muted);media.muted=true;}
  try{state.envelope=createSampleEnvelope(listener.context,state.volume);}catch(error){console.warn('Audio channel could not start:',error.message);}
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
   const state=active,t=Math.max(0,(time-state.start)/1000),f=samplePhase(t);resetInput();listener.setMasterVolume(0);
   for(const actor of [local,...remotes.values()]){if(!state.visibility.has(actor.root))state.visibility.set(actor.root,actor.root.visible);actor.root.visible=false;}
   camera.position.copy(state.position);aim.position.copy(camera.position);look.copy(state.rig.root.position).add(new T.Vector3(0,6.8+f.stretch*3,0));aim.lookAt(look);
   camera.quaternion.slerpQuaternions(state.rotation,aim.quaternion,f.turn);
   camera.fov=state.fov-f.turn*7;camera.updateProjectionMatrix();camera.updateMatrixWorld();
   const height=t<8.2?innerHeight*state.ratio:t<8.7?180:t<9.4?112:t<10.4?72:t<12?48:32;
   const ratio=t<8.2?state.ratio:Math.min(state.ratio,Math.max(24,height)/Math.max(1,innerHeight));
   if(Math.abs(renderer.getPixelRatio()-ratio)>.001)renderer.setPixelRatio(ratio);
   canvas.style.filter='brightness('+(1.25-f.dark*1.14)+') contrast('+(1+f.pressure*.35)+')';
   ambient.color.setRGB(1,1-f.red*.77,1-f.red*.76);ambient.intensity=state.ambientIntensity*(1-f.dark*.7);
   sun.color.setRGB(1,1-f.red*.86,1-f.red*.86);sun.intensity=state.sunIntensity*(1-f.dark*.8);
   state.rig.update(t);state.sky.update(t,camera);state.envelope?.update(t);state.mask.style.opacity=String(f.black);
   if(t>=15.5)complete();
  },
  render(){if(!active)return;renderer.autoClear=true;renderer.render(active.sky.scene,camera);renderer.autoClear=false;renderer.clearDepth();renderer.render(scene,camera);renderer.autoClear=true;},
  end(){complete();},
  dispose(){if(disposed)return;disposed=true;restore();abort.abort();style.remove();}
 };
}
