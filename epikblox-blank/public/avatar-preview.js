import {createSoftwareAvatarRenderer} from './software-avatar.js';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {attachAccessories,attachCreationAccessories,prepareAccessories} from './accessories.js';
import {accessoryAnchors,fitCreationAccessory,clearCreationAccessories} from './accessory-anchors.js';
import {createAvatarSurfaces,setAvatarFace,setAvatarClothing,setAvatarBlank,setAvatarClothingTextures} from './avatar-surfaces.js';
import {createBustusOverride} from './bustus-override.js';
import {loadCreationInfos} from './creations.js';

export const PREVIEW_COLORS={head:'#f5cd30',torso:'#0d69ac',leftarm:'#f5cd30',rightarm:'#f5cd30',leftleg:'#4b974b',rightleg:'#4b974b'};
export const LOCK_ICON='<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="10" width="14" height="11"/><path d="M8 10V6a4 4 0 0 1 8 0v4"/><path d="M12 14v3"/></svg>';
export async function createAvatarPreview(host,{interactive=true,autoRotate=true}={}){
  let renderer;
  try{renderer=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:!interactive});}catch{renderer=createSoftwareAvatarRenderer();}
  renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio||1,1.5));renderer.outputColorSpace=T.SRGBColorSpace;
  const canvas=renderer.domElement;canvas.className='avatar-canvas';canvas.setAttribute('aria-label','3D avatar. Drag to turn.');canvas.tabIndex=interactive?0:-1;
  host.replaceChildren(canvas);
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-2.8,2.8,3.6,-3.6,.1,100);
  scene.add(new T.HemisphereLight(0xffffff,0x929292,2));const light=new T.DirectionalLight(0xffffff,2);light.position.set(-3,5,8);scene.add(light);
  const gltf=await new GLTFLoader().loadAsync('/src/Avatar-2008.glb'),model=gltf.scene,parts={};
  model.traverse(p=>{
    if(p.isLight)p.visible=false;
    if(!p.isMesh)return;
    const name=p.name.toLowerCase().replace(/[^a-z]/g,'');
    p.material=new T.MeshPhongMaterial({color:PREVIEW_COLORS[name]||'#aaaaaa',shininess:18});
    if(name in PREVIEW_COLORS)parts[name]=p;
  });
  if(Object.keys(parts).length!==6)throw Error('The avatar needs all six body parts.');
  const box=new T.Box3().setFromObject(model),height=box.getSize(new T.Vector3()).y;
  model.scale.multiplyScalar(6/height);model.position.sub(box.setFromObject(model).getCenter(new T.Vector3()));scene.add(model);scene.updateMatrixWorld(true);
  accessoryAnchors(model,parts);
  const decorate=await createAvatarSurfaces();decorate(model,parts);
  const override=await createBustusOverride();
  const controls=interactive?new OrbitControls(camera,canvas):null;
  let view='full',queue=Promise.resolve(),frameId=0,disposed=false,blank=false,locked=!autoRotate;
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
  resize();const observer=interactive?new ResizeObserver(()=>resize()):null;observer?.observe(host);
  function draw(){renderer.render(scene,camera);}
  let last=performance.now();
  function animate(now){if(disposed)return;frameId=requestAnimationFrame(animate);if(document.hidden||renderer.isSoftwareRenderer&&now-last<100)return;const dt=Math.min((now-last)/1000,.05);last=now;controls?.update(dt);draw();}
  if(interactive)frameId=requestAnimationFrame(animate);
  const api={model,parts,renderer,
    setAppearance(profile={},catalog=false){
      queue=queue.catch(()=>{}).then(async()=>{
        if(disposed)return;
        blank=!!catalog;override.restore(scene);
        for(const [name,color] of Object.entries(PREVIEW_COLORS))parts[name].material.color.set(blank?'#a3a3a3':profile.colors?.[name]||color);
        await override.apply(scene,parts,blank?'':profile.username||'',blank?'normal':profile.material);
        const ids=profile.equipped||[];
        if(ids.length)await prepareAccessories(ids);
        attachAccessories(model,parts,ids);await attachCreationAccessories(model,parts,ids);
        await Promise.all([setAvatarFace(parts,profile.face||'Smile'),loadCreationInfos(ids).then(infos=>setAvatarClothing(parts,infos))]);
        setAvatarBlank(parts,blank);frame(catalog===true?'accessory':catalog||'full',!interactive);draw();
      });return queue;
    },
    setDraftAccessory(source,info){clearCreationAccessories(model);if(source)fitCreationAccessory(model,parts,source,info);draw();},
    setDraftClothing(texture,kind){setAvatarClothingTextures(parts,{[kind]:texture});draw();},
    setLocked(value){locked=!!value;if(controls)controls.autoRotate=!locked;return locked;},
    reset(){resetCamera();frame('full');draw();},
    frame,resize,
    snapshot(){draw();return canvas.toDataURL('image/png');},
    dispose(){disposed=true;cancelAnimationFrame(frameId);observer?.disconnect();controls?.dispose();override.restore(scene);renderer.dispose();canvas.remove();}
  };
  if(interactive)canvas.addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight'].includes(event.key))return;event.preventDefault();const p=camera.position.clone().sub(controls.target);p.applyAxisAngle(new T.Vector3(0,1,0),event.key==='ArrowLeft'?.15:-.15);camera.position.copy(controls.target).add(p);controls.update();});
  return api;
}
