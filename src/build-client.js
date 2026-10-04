import * as T from 'three';
import R from '@dimforge/rapier3d-compat';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {TransformControls} from 'three/addons/controls/TransformControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {Physics,STEP,WALK_SPEED} from '../epikblox-blank/public/physics.js';
import {createMobileControls} from '../epikblox-blank/public/mobile-controls.js';
import {attachRightDragCamera} from '../epikblox-blank/public/right-drag-camera.js';
import {attachCameraZoom} from '../epikblox-blank/public/camera-zoom.js';
import {isFirstPerson} from '../epikblox-blank/public/first-person.js';
import {createFirstPersonToolView} from '../epikblox-blank/public/first-person-tools.js';
import {createAvatarSurfaces,setAvatarFace,setAvatarClothing} from '../epikblox-blank/public/avatar-surfaces.js';
import {loadCreationInfos} from '../epikblox-blank/public/creations.js';
import {prepareAccessories,attachAccessories,attachCreationAccessories} from '../epikblox-blank/public/accessories.js';
import {createBustusOverride} from '../epikblox-blank/public/bustus-override.js';
import {cleanBuildWorld,MAX_PARTS,snap} from './build-model.js';
import {partGeometry,resizeFace} from './build-geometry.js';

const $=id=>document.getElementById(id),Y=new T.Vector3(0,1,0);
export async function startBuild(game,user,api) {
  let world=cleanBuildWorld(game.world),saved=JSON.stringify({name:game.name,world}),busy=false,tool='move',selected=null,shape=1,color='#c4281c',surface='studs',grid=1;
  let drag=null,gizmoBefore=null,changing=false,action=null,toolMesh=null,pendingJump=false,stopped=false;
  const undo=[],redo=[],keys=new Set(),meshes=new Map(),handles=[],stick=new T.Vector2();
  const status=(message,error=false)=>{$('build-status').textContent=message;$('build-status').classList.toggle('error',error);};
  const scene=new T.Scene();scene.background=new T.Color('#a7c9e5');scene.fog=new T.Fog('#a7c9e5',250,900);
  const renderer=new T.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;renderer.outputColorSpace=T.SRGBColorSpace;
  const canvas=renderer.domElement;$('viewport').append(canvas);
  const camera=new T.PerspectiveCamera(65,1,.03,1200);scene.add(camera);
  const orbit=new OrbitControls(camera,canvas);orbit.enablePan=false;orbit.enableDamping=false;orbit.minDistance=.05;orbit.maxDistance=120;orbit.maxPolarAngle=Math.PI-.01;orbit.mouseButtons={LEFT:null,MIDDLE:T.MOUSE.DOLLY,RIGHT:null};orbit.touches={ONE:null,TWO:T.TOUCH.DOLLY_ROTATE};
  const first=()=>isFirstPerson(camera,orbit);
  const removeCamera=attachRightDragCamera(canvas,camera,orbit,{isFirstPerson:first}),removeZoom=attachCameraZoom(canvas,camera,orbit);
  const toolView=createFirstPersonToolView(camera);
  scene.add(new T.AmbientLight(0xffffff,.9));const sun=new T.DirectionalLight(0xffffff,1.5);sun.position.set(-50,100,-40);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);Object.assign(sun.shadow.camera,{left:-90,right:90,top:90,bottom:-90,near:1,far:300});sun.shadow.normalBias=.03;sun.shadow.bias=-.0002;scene.add(sun,sun.target);
  const listener=new T.AudioListener();camera.add(listener);const sounds={};
  const play=name=>{if(!sounds[name]||listener.context.state!=='running')return;const source=listener.context.createBufferSource(),gain=listener.context.createGain();source.buffer=sounds[name];gain.gain.value=.3;source.connect(gain);gain.connect(listener.context.destination);source.start();source.onended=()=>{source.disconnect();gain.disconnect();};};
  addEventListener('pointerdown',()=>listener.context.resume().catch(()=>{}),{once:true});
  await R.init();
  const physicsMap=()=>({version:3,spawns:[world.spawn],parts:world.parts.map(part=>({...part,solid:true,anchored:true,alpha:1}))});
  let physics=new Physics(R,physicsMap()),mine=physics.add('build',world.spawn);
  const textures=new T.TextureLoader();
  const [image,avatarFile]=await Promise.all([new T.ImageLoader().loadAsync('/img/Surfaces.png'),new GLTFLoader().loadAsync('/src/Avatar-2008.glb')]);
  const texture=section=>{const tile=document.createElement('canvas');tile.width=64;tile.height=128;tile.getContext('2d').drawImage(image,0,section*128,64,128,0,0,64,128);const t=new T.CanvasTexture(tile);t.wrapS=t.wrapT=T.RepeatWrapping;t.colorSpace=T.NoColorSpace;t.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());return t;};
  const studs=texture(0),inlets=texture(1),materials=new Map();
  function brickMaterials(part){const key=part.color+part.surface;if(!materials.has(key)){const plain=new T.MeshPhongMaterial({color:part.color,shininess:16});const make=map=>{const m=plain.clone();m.map=map;m.onBeforeCompile=shader=>shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>','#include <map_fragment>\n#ifdef USE_MAP\ndiffuseColor.rgb *= 2.0;\n#endif');m.customProgramCacheKey=()=> 'build-surfaces-1';return m;};materials.set(key,[plain,plain,part.surface==='studs'?make(studs):plain,part.surface==='studs'?make(inlets):plain,plain,plain]);}return materials.get(key);}
  function syncPart(part) {
    let mesh=meshes.get(part.id);if(!mesh){mesh=new T.Mesh();mesh.userData.partId=part.id;mesh.castShadow=true;mesh.receiveShadow=true;meshes.set(part.id,mesh);scene.add(mesh);}
    const geometryKey=part.shape+':'+part.s.join(',');if(mesh.userData.geometryKey!==geometryKey){mesh.geometry.dispose();mesh.geometry=partGeometry(part);mesh.userData.geometryKey=geometryKey;}
    const mats=brickMaterials(part);mesh.material=part.shape===1?mats:mats[0];mesh.position.fromArray(part.p);mesh.quaternion.fromArray(part.q);mesh.scale.setScalar(1);mesh.updateMatrixWorld(true);return mesh;
  }
  function syncAll(){const ids=new Set(world.parts.map(p=>p.id));for(const [id,mesh] of meshes)if(!ids.has(id)){mesh.removeFromParent();mesh.geometry.dispose();meshes.delete(id);}world.parts.forEach(syncPart);}
  syncAll();
  const model=avatarFile.scene,root=new T.Group();root.add(model);scene.add(root);const parts={};
  const colors={head:'#f5cd30',torso:'#0d69ac',leftarm:'#f5cd30',rightarm:'#f5cd30',leftleg:'#4b974b',rightleg:'#4b974b',...user.data?.bodyColors};
  model.traverse(node=>{if(node.isLight)node.visible=false;if(!node.isMesh)return;const name=node.name.toLowerCase().replace(/[^a-z]/g,'');node.material=new T.MeshPhongMaterial({color:colors[name]||'#aaa',shininess:15});node.castShadow=true;node.receiveShadow=true;node.frustumCulled=false;if(colors[name])parts[name]=node;});
  root.updateMatrixWorld(true);const box=new T.Box3().setFromObject(model);model.scale.multiplyScalar(6/box.getSize(new T.Vector3()).y);box.setFromObject(model);const center=box.getCenter(new T.Vector3());model.position.sub(new T.Vector3(center.x,box.min.y,center.z));root.updateMatrixWorld(true);
  const mixer=new T.AnimationMixer(model),actions={};
  for(const clip of avatarFile.animations){
    const variations=clip.name.startsWith('Tool')?[[clip.name,clip.tracks.filter(t=>t.name.includes('RightShoulder'))]]:[[clip.name,clip.tracks],[clip.name+'Armed',clip.tracks.filter(t=>!t.name.includes('RightShoulder'))]];
    for(const [name,tracks] of variations){const action=mixer.clipAction(new T.AnimationClip(name,clip.duration,tracks));const loop=['Idle','Walk','Climb','ToolHold'].includes(clip.name);action.setLoop(loop?T.LoopRepeat:T.LoopOnce,loop?Infinity:1);action.clampWhenFinished=!loop;actions[name]=action;}
  }
  const actor={root,model,parts,tool:null,dead:false};
  await Promise.allSettled([
    createAvatarSurfaces().then(add=>{add(model,parts,[],[]);return Promise.all([setAvatarFace(parts,user.data?.face),loadCreationInfos(user.data?.equippedItems).then(infos=>setAvatarClothing(parts,infos))]);}),
    prepareAccessories().then(()=>attachAccessories(model,parts,user.data?.equippedItems)),
    attachCreationAccessories(model,parts,user.data?.equippedItems),
    createBustusOverride().then(override=>override.apply(root,parts,user.username,user.data?.avatarMaterial)),
    ...Object.entries({build:'/assets/2008/bass.wav',copy:'/build/assets/electronicpingshort.wav',delete:'/build/assets/hit.wav',equip:'/build/assets/switch.wav'}).map(async([name,url])=>{const response=await fetch(url);if(response.ok)sounds[name]=await listener.context.decodeAudioData(await response.arrayBuffer());})
  ]);
  const tools={};
  await Promise.allSettled([['build','trowel','TrowelTexture.png'],['copy','clonewand','CloneWandTexture.png']].map(async([key,name,file])=>{const [data,map]=await Promise.all([fetch('/assets/2008/'+name+'.json').then(r=>r.json()),textures.loadAsync('/assets/2008/'+file)]);const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(data.positions,3));geometry.setAttribute('normal',new T.Float32BufferAttribute(data.normals,3));geometry.setAttribute('uv',new T.Float32BufferAttribute(data.uv,2));map.colorSpace=T.SRGBColorSpace;tools[key]=new T.Mesh(geometry,new T.MeshPhongMaterial({map,shininess:20}));}));
  const setHeldTool=()=>{actor.tool?.removeFromParent();actor.tool=null;const template=tools[tool];const bone=model.getObjectByName('RightShoulder');actions.ToolHold?.stop();if(template&&bone){const held=template.clone();held.userData.gameTool=true;held.position.set(-.5,-1.5,0);held.castShadow=true;bone.add(held);actor.tool=held;actions.ToolHold?.reset().play();}action?.stop();action=null;};
  const outline=new T.BoxHelper(undefined,0xffff00);outline.material.depthTest=false;outline.renderOrder=999;outline.visible=false;scene.add(outline);
  const transform=new TransformControls(camera,canvas);transform.setMode('translate');transform.setTranslationSnap(null);transform.setSize(.7);const transformHelper=transform.getHelper();scene.add(transformHelper);
  const scaleRoot=new T.Group();scene.add(scaleRoot);
  for(let axis=0;axis<3;axis++)for(const sign of [-1,1]){const mesh=new T.Mesh(new T.SphereGeometry(.22,14,10),new T.MeshBasicMaterial({color:[0xe33c3c,0x3cd64f,0x3984ef][axis],depthTest:false}));mesh.userData={axis,sign};mesh.renderOrder=1001;scaleRoot.add(mesh);handles.push(mesh);}
  const getPart=()=>world.parts.find(p=>p.id===selected);
  function updateSelection(){
    const part=getPart(),mesh=meshes.get(selected);outline.visible=!!part&&!part.locked;
    if(outline.visible){outline.setFromObject(mesh);$('selection-name').textContent=part.name+' · '+part.s.map(n=>+n.toFixed(2)).join(' × ');}else $('selection-name').textContent='No brick selected';
    scaleRoot.visible=outline.visible&&tool==='scale';
    if(scaleRoot.visible)for(const handle of handles){const {axis,sign}=handle.userData;handle.position.set(0,0,0).setComponent(axis,sign*(part.s[axis]/2+.45)).applyQuaternion(mesh.quaternion).add(mesh.position);handle.scale.setScalar(Math.max(.7,camera.position.distanceTo(handle.position)/22));}
    if(outline.visible&&tool==='move'&&!drag){if(transform.object!==mesh)transform.attach(mesh);}else transform.detach();
  }
  const serialize=()=>JSON.stringify(world);
  const dirty=()=>JSON.stringify({name:$('game-name').value,world})!==saved;
  function record(before){if(before===serialize())return;undo.push(before);if(undo.length>70)undo.shift();redo.length=0;status('Unsaved changes');buttons();}
  const buttons=()=>{$('undo').disabled=!undo.length;$('redo').disabled=!redo.length;};
  function rebuildPhysics(){const p=mine.body.translation(),yaw=mine.yaw;physics.world.free();physics=new Physics(R,physicsMap());mine=physics.add('build',[p.x,p.y,p.z]);physics.place(mine,[p.x,p.y,p.z],[0,Math.sin(yaw/2),0,Math.cos(yaw/2)]);}
  function commit(before){rebuildPhysics();record(before);updateSelection();}
  transform.addEventListener('mouseDown',()=>{gizmoBefore=serialize();orbit.enabled=false;});
  transform.addEventListener('objectChange',()=>{if(changing||!transform.object)return;const part=getPart();if(!part)return;const original=gizmoBefore?JSON.parse(gizmoBefore).parts.find(p=>p.id===part.id):part;part.p=transform.object.position.toArray().map((n,i)=>original.p[i]+snap(n-original.p[i],i===1?.4:grid));transform.object.position.fromArray(part.p);outline.setFromObject(transform.object);});
  transform.addEventListener('mouseUp',()=>{orbit.enabled=true;if(gizmoBefore){commit(gizmoBefore);gizmoBefore=null;}});
  const raycaster=new T.Raycaster(),pointer=new T.Vector2();
  function ray(event){const rect=canvas.getBoundingClientRect();if(document.pointerLockElement===canvas)pointer.set(0,0);else pointer.set((event.clientX-rect.left)/rect.width*2-1,1-(event.clientY-rect.top)/rect.height*2);raycaster.setFromCamera(pointer,camera);return raycaster;}
  const hitWorld=(event,exclude=null)=>ray(event).intersectObjects([...meshes.entries()].filter(([id])=>id!==exclude).map(([,mesh])=>mesh),false)[0];
  function stackPoint(event,part,offset=new T.Vector3()) {
    const hit=hitWorld(event,part.id);if(!hit)return null;
    const normal=hit.face.normal.clone().transformDirection(hit.object.matrixWorld);if(normal.y<.65)return null;
    const dimensions=new T.Box3().setFromObject(meshes.get(part.id)).getSize(new T.Vector3());
    return [snap(hit.point.x+offset.x-dimensions.x/2,grid)+dimensions.x/2,+(hit.point.y+dimensions.y/2).toFixed(4),snap(hit.point.z+offset.z-dimensions.z/2,grid)+dimensions.z/2];
  }
  function select(id){selected=id;updateSelection();}
  function startDrag(event,part,before,hit,created=false){
    const offset=new T.Vector3().fromArray(part.p).sub(hit.point);offset.y=0;
    drag={kind:'move',id:part.id,before,original:structuredClone(part),offset,plane:new T.Plane(Y.clone(),-part.p[1]),startX:event.clientX,startY:event.clientY,moved:created,created};
    canvas.setPointerCapture(event.pointerId);orbit.enabled=false;select(part.id);
  }
  canvas.addEventListener('pointerdown',event=>{
    if(event.button!==0||transform.dragging||transform.axis||drag||tool==='walk')return;
    const before=serialize();
    if(tool==='scale'&&getPart()&&!getPart().locked){
      const hit=ray(event).intersectObjects(handles,false)[0];if(hit){
        const part=getPart(),{axis,sign}=hit.object.userData,direction=new T.Vector3().setComponent(axis,1).applyQuaternion(new T.Quaternion().fromArray(part.q));
        const normal=camera.getWorldDirection(new T.Vector3());normal.addScaledVector(direction,-normal.dot(direction));if(normal.length()<.05)return;normal.normalize();
        const plane=new T.Plane().setFromNormalAndCoplanarPoint(normal,hit.point);
        drag={kind:'scale',id:part.id,before,original:structuredClone(part),axis,sign,direction,plane,start:hit.point.clone()};canvas.setPointerCapture(event.pointerId);orbit.enabled=false;return;
      }
    }
    const hit=hitWorld(event);if(!hit){select(null);return;}
    const part=world.parts.find(p=>p.id===hit.object.userData.partId);if(!part)return;
    if(tool==='delete'){if(part.locked)return;world.parts=world.parts.filter(p=>p!==part);select(null);syncAll();commit(before);play('delete');return;}
    if(tool==='build'){
      if(world.parts.length>=MAX_PARTS){status('This game has reached its brick limit.',true);return;}
      const block={id:crypto.randomUUID(),name:shape===1?'Brick':shape===0?'Ball':'Cylinder',p:[0,0,0],s:shape===1?[4,1.2,2]:[2,2,2],q:[0,0,0,1],shape,color,surface,locked:false};
      const normal=hit.face.normal.clone().transformDirection(hit.object.matrixWorld);if(normal.y<.65)return;
      block.p=[snap(hit.point.x,grid),+(hit.point.y+block.s[1]/2).toFixed(4),snap(hit.point.z,grid)];world.parts.push(block);syncPart(block);startDrag(event,block,before,hit,true);return;
    }
    if(part.locked){select(null);return;}
    if(tool==='copy'){
      if(world.parts.length>=MAX_PARTS)return;const copy=structuredClone(part);copy.id=crypto.randomUUID();world.parts.push(copy);syncPart(copy);startDrag(event,copy,before,hit,true);return;
    }
    select(part.id);if(tool==='move')startDrag(event,part,before,hit);
  });
  canvas.addEventListener('pointermove',event=>{
    if(!drag)return;const part=world.parts.find(p=>p.id===drag.id);if(!part)return;
    if(drag.kind==='scale'){
      const point=ray(event).ray.intersectPlane(drag.plane,new T.Vector3());if(!point)return;
      Object.assign(part,resizeFace(drag.original,drag.axis,drag.sign,point.sub(drag.start).dot(drag.direction),grid));
    }else{
      if(document.pointerLockElement!==canvas&&Math.hypot(event.clientX-drag.startX,event.clientY-drag.startY)<3&&!drag.moved)return;
      drag.moved=true;let p=stackPoint(event,part,drag.offset);
      if(!p){const point=ray(event).ray.intersectPlane(drag.plane,new T.Vector3());if(!point)return;const dimensions=new T.Box3().setFromObject(meshes.get(part.id)).getSize(new T.Vector3());p=[snap(point.x+drag.offset.x-dimensions.x/2,grid)+dimensions.x/2,drag.original.p[1],snap(point.z+drag.offset.z-dimensions.z/2,grid)+dimensions.z/2];}
      part.p=p.map(n=>Math.min(2048,Math.max(-2048,n)));
    }
    syncPart(part);updateSelection();
  });
  function endDrag(event,cancel=false){if(!drag)return;const old=drag;drag=null;orbit.enabled=true;if(event.pointerId!=null&&canvas.hasPointerCapture(event.pointerId))canvas.releasePointerCapture(event.pointerId);if(cancel){world=JSON.parse(old.before);syncAll();rebuildPhysics();}else{commit(old.before);if(old.created)play(tool==='copy'?'copy':'build');}updateSelection();}
  canvas.addEventListener('pointerup',event=>endDrag(event));canvas.addEventListener('pointercancel',event=>endDrag(event,true));
  canvas.addEventListener('contextmenu',event=>event.preventDefault());
  function setTool(next){if(drag||transform.dragging)return;tool=next;for(const button of document.querySelectorAll('[data-tool]'))button.setAttribute('aria-pressed',String(button.dataset.tool===tool));canvas.style.cursor='url(/'+(tool==='delete'?'build/assets/HammerCursor.png':tool==='copy'?'build/assets/CloneCursor.png':tool==='scale'?'build/assets/ResizeCursor.png':tool==='move'?'build/assets/DragCursor.png':'assets/2008/ArrowCursor.png')+') 16 16, auto';orbit.touches.ONE=tool==='walk'?T.TOUCH.ROTATE:null;setHeldTool();updateSelection();play('equip');}
  document.querySelectorAll('[data-tool]').forEach(button=>button.addEventListener('click',()=>setTool(button.dataset.tool)));
  document.querySelectorAll('[data-shape]').forEach(button=>button.addEventListener('click',()=>{shape=Number(button.dataset.shape);for(const item of document.querySelectorAll('[data-shape]'))item.setAttribute('aria-pressed',String(item===button));setTool('build');}));
  const palette={'Bright red':'#c4281c','Bright blue':'#0d69ac','Bright yellow':'#f5cd30','Bright green':'#4b974b','Orange':'#da8541','Purple':'#7b2e8d','White':'#f2f3f3','Gray':'#a3a2a5','Black':'#1b2a35','Brown':'#7c5c46','Pink':'#ff98dc','Sand':'#d7c59a'};
  for(const [name,value] of Object.entries(palette)){const button=document.createElement('button');button.title=name;button.setAttribute('aria-label',name);button.style.background=value;button.setAttribute('aria-pressed',String(value===color));button.addEventListener('click',()=>{color=value;for(const item of $('colors').children)item.setAttribute('aria-pressed',String(item===button));const part=getPart();if(part&&!part.locked){const before=serialize();part.color=color;syncPart(part);record(before);}});$('colors').append(button);}
  $('surface').addEventListener('change',()=>{surface=$('surface').value;const part=getPart();if(part&&!part.locked){const before=serialize();part.surface=surface;syncPart(part);record(before);}});
  $('snap').addEventListener('change',()=>{grid=Number($('snap').value);transform.setTranslationSnap(null);});
  $('rotate-brick').addEventListener('click',()=>{const part=getPart();if(!part||part.locked||drag)return;const before=serialize();part.q=new T.Quaternion().setFromAxisAngle(Y,Math.PI/2).multiply(new T.Quaternion().fromArray(part.q)).toArray();syncPart(part);commit(before);});
  function history(back){if(drag||transform.dragging)return;const from=back?undo:redo,to=back?redo:undo;if(!from.length)return;to.push(serialize());world=JSON.parse(from.pop());selected=null;syncAll();rebuildPhysics();updateSelection();buttons();status('Unsaved changes');}
  $('undo').onclick=()=>history(true);$('redo').onclick=()=>history(false);
  $('game-name').value=game.name;$('game-name').addEventListener('input',()=>status('Unsaved changes'));
  function thumbnail(){
    const originalPosition=camera.position.clone(),originalQuaternion=camera.quaternion.clone(),originalAspect=camera.aspect,visible=root.visible;
    const bounds=new T.Box3();for(const [id,mesh] of meshes)if(id!=='baseplate')bounds.expandByObject(mesh);
    if(bounds.isEmpty())bounds.setFromCenterAndSize(new T.Vector3(),new T.Vector3(16,8,16));
    const center=bounds.getCenter(new T.Vector3()),radius=Math.max(12,bounds.getSize(new T.Vector3()).length());
    camera.position.copy(center).add(new T.Vector3(-.7,.65,1).normalize().multiplyScalar(radius));camera.aspect=16/9;camera.lookAt(center);camera.updateProjectionMatrix();root.visible=false;renderer.render(scene,camera);
    const image=document.createElement('canvas');image.width=320;image.height=180;image.getContext('2d').drawImage(canvas,0,0,320,180);const data=image.toDataURL('image/png');
    camera.position.copy(originalPosition);camera.quaternion.copy(originalQuaternion);camera.aspect=originalAspect;camera.updateProjectionMatrix();root.visible=visible;renderer.render(scene,camera);return data;
  }
  $('save-game').onclick=async()=>{if(busy||drag||transform.dragging)return;busy=true;$('save-game').disabled=true;const name=$('game-name').value,worldCopy=structuredClone(world);status('Publishing…');try{const result=await api('/'+game.id+'/publish',{method:'POST',body:JSON.stringify({name,world:worldCopy,revision:game.revision,thumbnail:thumbnail()})});game.revision=result.revision;saved=JSON.stringify({name,world:worldCopy});status(dirty()?'Published. New changes are not published yet.':'Published to Games!');const link=document.createElement('a');link.href=result.url;link.target='_blank';link.rel='noopener';link.textContent='Open game';$('build-status').append(' ',link);}catch(error){status(error.message,true);}finally{busy=false;$('save-game').disabled=false;}};
  $('export-game').onclick=()=>{const blob=new Blob([JSON.stringify({name:$('game-name').value,world},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=($('game-name').value.replace(/[^a-z0-9_-]/gi,'_')||'game')+'.epikblox.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  $('back-build').onclick=event=>{if(dirty()&&!confirm('Leave without saving your changes?'))event.preventDefault();};
  addEventListener('beforeunload',event=>{if(dirty()){event.preventDefault();event.returnValue='';}});
  $('reset-player').onclick=()=>physics.place(mine,world.spawn);
  $('options-toggle').onclick=()=>{$('brick-panel').hidden=!$('brick-panel').hidden;$('options-toggle').setAttribute('aria-expanded',String(!$('brick-panel').hidden));};
  if(innerWidth<800){$('brick-panel').hidden=true;$('options-toggle').setAttribute('aria-expanded','false');}
  const mobile=createMobileControls((x,y)=>stick.set(x,y));
  const typing=()=>['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName);
  addEventListener('keydown',event=>{if(typing())return;if(event.code==='Space'){event.preventDefault();if(!event.repeat)pendingJump=true;}if((event.ctrlKey||event.metaKey)&&event.code==='KeyS'){event.preventDefault();$('save-game').click();return;}if((event.ctrlKey||event.metaKey)&&['KeyZ','KeyY'].includes(event.code)){event.preventDefault();history(event.code==='KeyZ'&&!event.shiftKey);return;}if(/^Digit[1-6]$/.test(event.code)){setTool(['move','scale','build','copy','delete','walk'][Number(event.code.slice(-1))-1]);return;}keys.add(event.code);});
  addEventListener('keyup',event=>keys.delete(event.code));addEventListener('blur',()=>{keys.clear();stick.set(0,0);pendingJump=false;endDrag({},true);});
  function resize(){renderer.setSize(innerWidth,innerHeight);camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();}
  addEventListener('resize',resize);resize();root.position.fromArray(world.spawn);orbit.target.copy(root.position).add(new T.Vector3(0,5,0));camera.position.copy(orbit.target).add(new T.Vector3(0,6,-18));orbit.update();setTool('move');buttons();
  $('build-loading').hidden=true;status('Game loaded. Choose Build to add bricks.');
  let last=performance.now(),accumulator=0;
  renderer.setAnimationLoop(now=>{
    if(stopped)return;const dt=Math.min((now-last)/1000,.08);last=now;if(document.hidden){accumulator=0;return;}
    const azimuth=orbit.getAzimuthalAngle(),x=typing()?0:Number(keys.has('KeyD'))-Number(keys.has('KeyA'))+stick.x,z=typing()?0:Number(keys.has('KeyS'))-Number(keys.has('KeyW'))+stick.y;
    const direction=new T.Vector3(x*Math.cos(azimuth)+z*Math.sin(azimuth),0,-x*Math.sin(azimuth)+z*Math.cos(azimuth)).clampLength(0,1);
    accumulator+=dt;while(accumulator>=STEP){accumulator-=STEP;physics.input(mine,{x:direction.x,z:direction.z,j:mobile.takeJump()||pendingJump,lookYaw:first()?Math.atan2(-Math.sin(azimuth),-Math.cos(azimuth)):undefined});pendingJump=false;physics.step();if(physics.events.some(e=>e.name==='void'))physics.place(mine,world.spawn);}
    root.position.copy(mine.body.translation());root.quaternion.copy(mine.body.rotation());
    const next=actions[mine.state+(actor.tool?'Armed':'')]||actions.Idle;if(action!==next){action?.fadeOut(.12);next?.reset().fadeIn(.12).play();action=next;}if(mine.state==='Walk')action?.setEffectiveTimeScale(Math.max(.3,mine.speed/WALK_SPEED));mixer.update(dt);
    const target=root.position.clone().add(new T.Vector3(0,5,0));camera.position.add(target.clone().sub(orbit.target));orbit.target.copy(target);orbit.update();const fp=first();root.visible=!fp;toolView.update(actor,fp);updateSelection();renderer.render(scene,camera);toolView.render(renderer);
  });
  addEventListener('pagehide',()=>{stopped=true;renderer.setAnimationLoop(null);removeCamera();removeZoom();mobile.destroy?.();toolView.dispose();transform.dispose();orbit.dispose();physics.world.free();renderer.dispose();},{once:true});
}
