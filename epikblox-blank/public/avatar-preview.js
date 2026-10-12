import {loadWaterNormals} from './classic-water.js';
import {createSoftwareAvatarRenderer} from './software-avatar.js';
import * as T from 'three';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {assetBytes,latestTask,bounded} from './asset-loading.js';
import {warmAvatar} from './avatar-readiness.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {attachAccessories,prepareCreationAccessories,applyCreationAccessories,prepareAccessories} from './accessories.js';
import {accessoryAnchors,fitCreationAccessory,clearCreationAccessories} from './accessory-anchors.js';
import {createAvatarSurfaces,prepareAvatarFace,applyAvatarFace,prepareAvatarClothing,setAvatarBlank,setAvatarClothingTextures} from './avatar-surfaces.js';
import {createBustusOverride} from './bustus-override.js';
import {loadCreationInfos} from './creations.js';

export const PREVIEW_COLORS={head:'#f5cd30',torso:'#0d69ac',leftarm:'#f5cd30',rightarm:'#f5cd30',leftleg:'#4b974b',rightleg:'#4b974b'};
export const LOCK_ICON='<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="10" width="14" height="11"/><path d="M8 10V6a4 4 0 0 1 8 0v4"/><path d="M12 14v3"/></svg>';
let templateTask;
function avatarTemplate(){return templateTask ||= assetBytes('/src/Avatar-2008.glb').then(bytes=>new GLTFLoader().parseAsync(bytes,'/src/')).catch(error=>{templateTask=null;throw error;});}
export async function createAvatarPreview(host,{interactive=true,autoRotate=true,signal}={}){
  let disposed=false;
  const earlyAbort=()=>{disposed=true;};
  signal?.addEventListener('abort',earlyAbort,{once:true});
  addEventListener('pagehide',earlyAbort,{once:true});
  let renderer;
  try{renderer=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:!interactive});}catch{renderer=createSoftwareAvatarRenderer();}
  renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio||1,1.5));renderer.outputColorSpace=T.SRGBColorSpace;
  const canvas=renderer.domElement;canvas.className='avatar-canvas';canvas.setAttribute('aria-label','3D avatar. Drag to turn.');canvas.tabIndex=interactive?0:-1;
  host.replaceChildren(canvas);
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-2.8,2.8,3.6,-3.6,.1,100);
  scene.add(new T.HemisphereLight(0xffffff,0x929292,2));const light=new T.DirectionalLight(0xffffff,2);light.position.set(-3,5,8);scene.add(light);
  let template,decorate;
  try{[template,decorate]=await Promise.all([avatarTemplate(),createAvatarSurfaces()]);if(disposed||signal?.aborted)throw Error('Preview disposed');}
  catch(error){renderer.dispose();canvas.remove();signal?.removeEventListener('abort',earlyAbort);removeEventListener('pagehide',earlyAbort);throw error;}
  let model=new T.Group(),parts={},current=null;
  async function construct(){
    const model=clone(template.scene),parts={},geometries=[],materials=[],override=await createBustusOverride();
    model.traverse(p=>{
      if(p.isLight)p.visible=false;if(!p.isMesh)return;
      const name=p.name.toLowerCase().replace(/[^a-z]/g,'');
      p.material=new T.MeshPhongMaterial({color:PREVIEW_COLORS[name]||'#aaaaaa',shininess:18});materials.push(p.material);
      if(name in PREVIEW_COLORS)parts[name]=p;
    });
    const state={model,parts,override,geometries,materials};
    if(Object.keys(parts).length!==6){release(state);throw Error('The avatar needs all six body parts.');}
    const box=new T.Box3().setFromObject(model),height=box.getSize(new T.Vector3()).y;
    model.scale.multiplyScalar(6/height);model.position.sub(box.setFromObject(model).getCenter(new T.Vector3()));model.updateMatrixWorld(true);
    try{accessoryAnchors(model,parts);decorate(model,parts,geometries);}catch(error){release(state);throw error;}
    return state;
  }
  function release(state){if(!state)return;state.override.restore(state.model);state.model.removeFromParent();state.geometries.forEach(g=>g.dispose());state.materials.forEach(m=>m.dispose());state.model.traverse(p=>{if(p.isSkinnedMesh)p.skeleton.dispose();});}
  const controls=interactive?new OrbitControls(camera,canvas):null;
  let view='full',frameId=0,blank=false,locked=!autoRotate,visible=true,animated=false;
  const resetCamera=()=>{camera.position.set(-6,3.2,15);camera.lookAt(0,0,0);if(controls){controls.target.set(0,0,0);controls.update();}};
  resetCamera();
  if(controls){controls.enablePan=false;controls.enableZoom=false;controls.enableDamping=false;controls.autoRotate=!locked;controls.autoRotateSpeed=.45;controls.minPolarAngle=.45;controls.maxPolarAngle=Math.PI-.45;controls.touches.ONE=T.TOUCH.ROTATE;}
  let width=280,heightPx=400;
  function frame(kind='full',reset=true){
    view=kind;
    if(reset)resetCamera();
    if(kind==='full'){
      camera.top=3.6;camera.bottom=-3.6;camera.left=-3.6*width/heightPx;camera.right=3.6*width/heightPx;
    }else{
      model.updateWorldMatrix(true,true);
      const names=kind==='pants'?['torso','leftleg','rightleg']:['shirt','tshirt'].includes(kind)?['torso','leftarm','rightarm']:['head'];
      const focus=new T.Box3();for(const name of names)focus.union(new T.Box3().setFromObject(parts[name]));
      if(kind==='accessory')model.traverse(p=>{if(p.userData.accessoryId||p.userData.creationId)focus.union(new T.Box3().setFromObject(p));});
      const center=focus.getCenter(new T.Vector3());camera.position.copy(center).add(new T.Vector3(-6,2.4,12));camera.lookAt(center);camera.updateMatrixWorld(true);
      let half=0;for(const x of [focus.min.x,focus.max.x])for(const y of [focus.min.y,focus.max.y])for(const z of [focus.min.z,focus.max.z]){const p=new T.Vector3(x,y,z).applyMatrix4(camera.matrixWorldInverse);half=Math.max(half,Math.abs(p.x),Math.abs(p.y));}
      half*=1.1;camera.top=half;camera.bottom=-half;camera.left=-half;camera.right=half;
    }
    camera.updateProjectionMatrix();
  }
  function resize(w=host.clientWidth||280,h=host.clientHeight||400){width=Math.max(1,w);heightPx=Math.max(1,h);renderer.setSize(width,heightPx,false);frame(view,false);}
  resize();const observer=interactive?new ResizeObserver(()=>{resize();requestDraw();}):null;observer?.observe(host);
  function draw(){if(!disposed)renderer.render(scene,camera);}
  let last=performance.now();
  function needsFrames(){return interactive&&visible&&!document.hidden&&(!locked||animated);}
  function requestDraw(){if(disposed||frameId||document.hidden||!visible)return;frameId=requestAnimationFrame(animate);}
  function animate(now){
    frameId=0;if(disposed||document.hidden||!visible)return;
    if(renderer.isSoftwareRenderer&&now-last<100){if(needsFrames())requestDraw();return;}
    const dt=Math.min((now-last)/1000,.05);last=now;controls?.update(dt);draw();
    if(needsFrames())requestDraw();
  }
  controls?.addEventListener('change',requestDraw);
  const visibility=()=>{cancelAnimationFrame(frameId);frameId=0;if(!document.hidden)requestDraw();};
  document.addEventListener('visibilitychange',visibility);
  const intersection=interactive&&typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;if(visible)requestDraw();else{cancelAnimationFrame(frameId);frameId=0;}}):null;
  intersection?.observe(host);
  const appearances=latestTask(async({profile,catalog},isCurrent)=>{
    const state=await construct();
    try{
      const {model,parts,override}=state,ids=profile.equipped||[],blank=!!catalog;
      for(const [name,color] of Object.entries(PREVIEW_COLORS))parts[name].material.color.set(blank?'#a3a3a3':profile.colors?.[name]||color);
      const [material,builtins,uploaded,face,clothing]=await Promise.all([
        override.apply(model,parts,blank?'':profile.username||'',blank?'normal':profile.material).then(()=>!blank&&profile.material==='water'?loadWaterNormals():null).then(()=>true).catch(()=>false),
        prepareAccessories(ids),prepareCreationAccessories(ids),prepareAvatarFace(profile.face||'Smile'),
        loadCreationInfos(ids).then(prepareAvatarClothing)
      ]);
      if(!isCurrent())return state;
      attachAccessories(model,parts,ids);applyCreationAccessories(model,parts,uploaded);applyAvatarFace(parts,face);setAvatarClothingTextures(parts,clothing.textures);setAvatarBlank(parts,blank);
      const warmed=await bounded(warmAvatar(renderer,model,parts,scene,camera).then(()=>true),3000).catch(()=>false);
      state.catalog=catalog;state.animated=!blank&&profile.material==='water';
      state.result={ok:material&&builtins&&uploaded.ok&&face.ok&&clothing.ok,status:material&&builtins&&uploaded.ok&&face.ok&&clothing.ok?'ready':'fallback',body:true,warmed,material,accessories:builtins&&uploaded.ok,face:face.ok,clothing:clothing.ok};
      return state;
    }catch(error){release(state);throw error;}
  },state=>{
    release(current);current=state;model=state.model;parts=state.parts;scene.add(model);animated=state.animated;
    frame(state.catalog===true?'accessory':state.catalog||'full',!interactive);draw();requestDraw();
  },release);
  const api={get model(){return model;},get parts(){return parts;},renderer,appearanceReady:Promise.resolve({ok:false,status:'empty'}),
    setAppearance(profile={},catalog=false){
      host.setAttribute('aria-busy','true');host.dataset.appearanceState='loading';
      api.appearanceReady=appearances.update({profile:{...profile,colors:{...profile.colors},equipped:[...(profile.equipped||[])]},catalog}).then(result=>{if(!disposed&&result.status!=='superseded'){host.setAttribute('aria-busy','false');host.dataset.appearanceState=result.status;}return result;});return api.appearanceReady;
    },
    setDraftAccessory(source,info){clearCreationAccessories(model);if(source)fitCreationAccessory(model,parts,source,info);draw();},
    setDraftClothing(texture,kind){setAvatarClothingTextures(parts,{[kind]:texture});draw();},
    setLocked(value){locked=!!value;if(controls)controls.autoRotate=!locked;requestDraw();return locked;},
    reset(){resetCamera();frame('full');draw();},
    frame(...args){frame(...args);requestDraw();},resize(...args){resize(...args);requestDraw();},
    snapshot(){draw();return canvas.toDataURL('image/png');},
    dispose(){if(disposed&&cleaned)return;disposed=true;cleaned=true;appearances.dispose();cancelAnimationFrame(frameId);observer?.disconnect();intersection?.disconnect();controls?.dispose();document.removeEventListener('visibilitychange',visibility);signal?.removeEventListener('abort',onAbort);removeEventListener('pagehide',onAbort);release(current);current=null;renderer.dispose();canvas.remove();}
  };
  let cleaned=false;const onAbort=()=>api.dispose();signal?.removeEventListener('abort',earlyAbort);removeEventListener('pagehide',earlyAbort);signal?.addEventListener('abort',onAbort,{once:true});addEventListener('pagehide',onAbort,{once:true});
  try{current=await construct();}catch(error){api.dispose();throw error;}model=current.model;parts=current.parts;for(const part of Object.values(parts))part.material.color.set('#a3a3a3');setAvatarBlank(parts,true);scene.add(model);draw();
  if(disposed){release(current);current=null;throw Error('Preview disposed');}
  if(interactive)canvas.addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight'].includes(event.key))return;event.preventDefault();const p=camera.position.clone().sub(controls.target);p.applyAxisAngle(new T.Vector3(0,1,0),event.key==='ArrowLeft'?.15:-.15);camera.position.copy(controls.target).add(p);controls.update();});
  return api;
}
