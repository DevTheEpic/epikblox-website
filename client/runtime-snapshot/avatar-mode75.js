export const LOCK_ICON='';
export async function createAvatarPreview(host,{
 loadRenderer=()=>import('/avatar-preview.js?v=86'),
 loadIdle=()=>import('/avatar-idle75.js?v=85'),
 loadRoom=()=>import('/avatar-backdrop93.js?v=93')
}={}){
 const doc=host.ownerDocument;
 const backdrop=doc.createElement('div');backdrop.className='avatar-backdrop76';backdrop.setAttribute('aria-hidden','true');
 // Preserved gold rays and sparkles background, shared by 2D and 3D.
 const image=doc.createElement('img'),stage=doc.createElement('div'),toggle=doc.createElement('button'),status=doc.createElement('span');
 image.className='avatar-image75';image.alt='Your avatar';
 stage.className='avatar-stage75';stage.hidden=true;
 toggle.className='avatar-mode75';toggle.type='button';
 toggle.setAttribute('data-no-icons','');
 status.className='avatar-status75';status.setAttribute('role','status');status.hidden=true;
 host.replaceChildren(backdrop,image,stage,toggle,status);host.classList.add('avatar-preview75');
 const lock=doc.getElementById('avatar-lock');if(lock){lock.hidden=true;lock.style.setProperty('display','none','important');}
 let mode='2d',profile=null,signature='',imageSignature='',view=null,idle=null,room=null,controller=null,disposed=false,generation=0,appearanceRevision=0;
 const key=p=>JSON.stringify(p);
 function labels(){host.dataset.previewMode=mode;toggle.textContent=mode==='3d'?'2D':'3D';toggle.setAttribute('aria-label',mode==='3d'?'Show 2D avatar':'Show 3D avatar');toggle.setAttribute('aria-pressed',String(mode==='3d'));}
 function showError(message){status.textContent=message;status.hidden=!message;}
 function release(){controller?.abort();controller=null;idle?.dispose();idle=null;room?.dispose();room=null;delete host.dataset.room;view?.dispose();view=null;stage.replaceChildren();}
 async function staticPreview(p,revision,initial){
  if(initial){
   image.src='/api/avatar-image?user='+encodeURIComponent(p.username)+'&format=png';
   imageSignature=key(p);
   return {ok:true,status:'ready'};
  }
  const target=doc.createElement('div');target.style.cssText='position:fixed;left:-10000px;top:0;width:280px;height:400px;';doc.body.append(target);
  let temporary;
  try{
   const renderer=await loadRenderer();
   if(disposed||revision!==appearanceRevision)return {ok:false,status:'superseded'};
   temporary=await renderer.createAvatarPreview(target,{interactive:false,autoRotate:false});
   const result=await temporary.setAppearance(p);
   if(!disposed&&revision===appearanceRevision){image.src=temporary.snapshot();imageSignature=key(p);}
   return result;
  }finally{temporary?.dispose();target.remove();}
 }
 async function setMode(next){
  const token=++generation;release();mode=next;labels();showError('');stage.hidden=true;image.hidden=false;
  if(disposed)return;
  if(next==='2d'){if(profile&&imageSignature!==signature)void staticPreview(profile,appearanceRevision,false).catch(()=>showError('Avatar image could not update. Try the 3D view.'));return;}
  controller=new AbortController();const signal=controller.signal;
  host.setAttribute('aria-busy','true');
  try{
   const [renderer,motion,roomModule]=await Promise.all([loadRenderer(),loadIdle(),loadRoom()]);
   if(disposed||token!==generation)return;
   const created=await renderer.createAvatarPreview(stage,{interactive:true,autoRotate:false,signal});
   if(disposed||token!==generation){created.dispose();return;}
   view=created;
   if(!view.controls||!view.animations||!view.setAnimating)throw Error('3D preview is updating. Try again shortly.');
   view.setLocked(true);view.controls.autoRotate=false;view.controls.enableZoom=true;view.controls.minZoom=.55;view.controls.maxZoom=2.5;
   stage.hidden=false;view.resize(host.clientWidth||280,host.clientHeight||400);
   let revision;
   do{revision=appearanceRevision;await view.setAppearance(profile||{});}while(!disposed&&token===generation&&revision!==appearanceRevision);
   if(disposed||token!==generation)return;
   const createdRoom=await roomModule.attachAvatarRoom(view,{signal});
   if(disposed||token!==generation){createdRoom.dispose();return;}
   room=createdRoom;host.dataset.room=room.mode;motion.fitPreview?.(view);idle=motion.startPreviewIdle(view);image.hidden=true;
  }catch(error){
   if(disposed||token!==generation)return;
   release();mode='2d';stage.hidden=true;image.hidden=false;labels();showError(error.message||'3D preview could not load. Please retry.');
  }finally{if(token===generation)host.setAttribute('aria-busy','false');}
 }
 toggle.addEventListener('click',()=>void setMode(mode==='2d'?'3d':'2d'));
 labels();
 const api={
  appearanceReady:Promise.resolve({ok:false,status:'empty'}),
  setAppearance(value={}){
   const next={...value,colors:{...value.colors},equipped:[...(value.equipped||[])]},nextKey=key(next),initial=!profile;
   if(nextKey===signature)return api.appearanceReady;
   profile=next;signature=nextKey;const revision=++appearanceRevision;image.alt=(profile.username||'Your')+' avatar';
   if(view){api.appearanceReady=view.setAppearance(profile).then(result=>{if(!disposed&&revision===appearanceRevision){view?.setAnimating(true);idle?.refresh();}return result;});}
   else api.appearanceReady=staticPreview(profile,revision,initial).catch(()=>{if(!disposed&&revision===appearanceRevision)showError('Avatar image could not update. Try the 3D view.');return {ok:false,status:'fallback'};});
   return api.appearanceReady;
  },
  // Compatibility for older cached character-page scripts. The visible control
  // is the mode switch; automatic rotation is always disabled.
  setLocked(){return true;},
  dispose(){if(disposed)return;disposed=true;++generation;++appearanceRevision;release();host.replaceChildren();}
 };
 return api;
}
