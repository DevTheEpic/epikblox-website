import * as T from 'three';
import {createBuildRenderer} from './build-renderer.js';
import {pickBuildWorld,latestPointerUpdate} from './build-picking.js';
import {SURFACE_ATLAS_URL,createSurfaceTexture} from '../epikblox-blank/public/surface-atlas.js';
import {TransformControls} from 'three/addons/controls/TransformControls.js';
import {startGame} from '../epikblox-blank/public/game.js';
import {cleanBuildWorld,buildWorldToMap,MAX_PARTS,snap} from './build-model.js';
import {partGeometry,resizeFace} from './build-geometry.js';
import {buildChanges,applyBuildChanges,reverseBuildChanges} from './build-operations.js';
import {createBuildSync} from './build-sync.js';
import {newTerrainSpec} from '../epikblox-blank/public/procedural-terrain.js';
import {mountBuildDashboard} from '/build/dashboard.js';

const $=id=>document.getElementById(id),Y=new T.Vector3(0,1,0);
export async function startBuild(game,user,api,loading) {
  let world=cleanBuildWorld(game.world),saved=JSON.stringify({name:game.name,world}),busy=false,tool='move',selected=null,shape=1,color='#c4281c',surface='studs',grid=1;
  let drag=null,gizmoBefore=null,gizmoOriginal=null,changing=false,stopped=false,sharedSync=null;
  const undo=[],redo=[],meshes=new Map(),pickGeometries=new Map(),handles=[];
  function pickGeometry(shape){if(!pickGeometries.has(shape))pickGeometries.set(shape,partGeometry({shape,s:[1,1,1]}));return pickGeometries.get(shape);}
  const status=(message,error=false)=>{$('build-status').textContent=message;$('build-status').classList.toggle('error',error);};
  let updateEditor=()=>{},editorTap=()=>{},editorEquip=()=>{},editorStatus=()=>{},buildState=null;
  const toolNames=['move','scale','build','copy','delete','walk'];
  const editorTools=[{name:'Move',icon:'/assets/2008/GameTool.png'},{name:'Scale',icon:'/build/assets/scale.svg'},{name:'Build',icon:'/assets/2008/Wall.png'},{name:'Copy',icon:'/assets/2008/Clone.png'},{name:'Delete',icon:'/assets/2008/Hammer.png'},{name:'Walk',icon:'/build/assets/walk.svg'}];
  const engine=await startGame({loading,editor:true,multiplayer:true,gameId:'build:'+game.id,game:{name:game.name,tools:[]},map:buildWorldToMap(world),user,host:$('viewport'),editorTools,onEditorEquip:slot=>editorEquip(slot),onEditorStatus:(...args)=>editorStatus(...args),onEditorTap:event=>{if(event.pointerType!=='mouse')editorTap(event);},canWalkClick:()=>tool==='walk',cameraEnabled:()=>!drag&&!gizmoBefore,onBuildState:state=>{if(sharedSync)sharedSync.receive(state);else buildState=state;},onConnection:(connected,reason)=>{$('edit-presence').textContent=connected?'Live editing':'Reconnecting…';if(connected)engine.editorEquip(tool);else if(reason)status(reason,true);},onFrame:()=>updateEditor()});
  const {scene,skyScene,renderer,canvas,camera,listener,local:actor}=engine,orbit=engine.controls,root=actor.root,model=actor.model;
  const sounds={};
  const play=name=>{if(!sounds[name]||listener.context.state!=='running')return;const source=listener.context.createBufferSource(),gain=listener.context.createGain();source.buffer=sounds[name];gain.gain.value=.3;source.connect(gain);gain.connect(listener.context.destination);source.start();source.onended=()=>{source.disconnect();gain.disconnect();};};
  const physicsMap=()=>buildWorldToMap(world);
  const textures=new T.TextureLoader();
  const image=await new T.ImageLoader().loadAsync(SURFACE_ATLAS_URL);
  const options={anisotropy:Math.min(8,renderer.capabilities.getMaxAnisotropy())};
  const studs=createSurfaceTexture(image,0,options),inlets=createSurfaceTexture(image,1,options),batches=createBuildRenderer(scene,studs,inlets,MAX_PARTS),pickMaterial=new T.MeshBasicMaterial();
  function syncPart(part) {
    let mesh=meshes.get(part.id);if(!mesh){mesh=new T.Mesh(pickGeometry(part.shape),pickMaterial);mesh.visible=false;mesh.matrixAutoUpdate=false;mesh.userData.partId=part.id;mesh.userData.worldShadowReceiver=true;mesh.castShadow=false;mesh.receiveShadow=true;meshes.set(part.id,mesh);scene.add(mesh);}
    const renderKey=JSON.stringify([part.shape,part.s,part.p,part.q,part.color,part.surface]);if(mesh.userData.renderKey===renderKey)return mesh;mesh.userData.renderKey=renderKey;
    mesh.geometry=pickGeometry(part.shape);
    batches.sync(part);mesh.position.fromArray(part.p);mesh.quaternion.fromArray(part.q);mesh.scale.fromArray(part.s);mesh.updateMatrix();mesh.updateMatrixWorld(true);return mesh;
  }
  function syncAll(){const ids=new Set(world.parts.map(p=>p.id));for(const [id,mesh] of meshes)if(!ids.has(id)){mesh.removeFromParent();meshes.delete(id);batches.remove(id);}world.parts.forEach(syncPart);}
  syncAll();
  void Promise.allSettled(Object.entries({build:'/assets/2008/bass.wav',copy:'/assets/2008/bass.wav',delete:'/assets/2008/collide.wav',equip:'/assets/2008/unsheath.wav'}).map(async([name,url])=>{const response=await fetch(url,{signal:AbortSignal.timeout(10000)});if(response.ok)sounds[name]=await listener.context.decodeAudioData(await response.arrayBuffer());}));
  const tools={};
  void Promise.allSettled([['build','trowel','TrowelTexture.png'],['copy','clonewand','CloneWandTexture.png']].map(async([key,name,file])=>{const [data,map]=await Promise.all([fetch('/assets/2008/'+name+'.json',{signal:AbortSignal.timeout(10000)}).then(r=>r.json()),textures.loadAsync('/assets/2008/'+file)]);const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(data.positions,3));geometry.setAttribute('normal',new T.Float32BufferAttribute(data.normals,3));geometry.setAttribute('uv',new T.Float32BufferAttribute(data.uv,2));map.colorSpace=T.SRGBColorSpace;tools[key]=new T.Mesh(geometry,new T.MeshPhongMaterial({map,shininess:20}));}));
  const setHeldTool=()=>{actor.tool?.removeFromParent();actor.tool=null;const template=tools[tool],bone=model.getObjectByName('RightShoulder');if(template&&bone){const held=template.clone();held.userData.gameTool=true;held.position.set(-.5,-1.5,0);held.castShadow=true;bone.add(held);actor.tool=held;}actor.setEquipment(actor.tool?1:0);};
  editorStatus=(remote,data,self)=>{
    const name=self?tool:data.editorTool;
    if(remote.dead)return;
    if(self){if(tools[name]&&!remote.tool)setHeldTool();return;}
    if(remote.editorTool===name&&(!tools[name]||remote.tool))return;
    remote.editorTool=name;remote.tool?.removeFromParent();remote.tool=null;
    const bone=remote.model.getObjectByName('RightShoulder'),template=tools[name];if(bone&&template){remote.tool=template.clone();remote.tool.userData.gameTool=true;remote.tool.position.set(-.5,-1.5,0);remote.tool.castShadow=true;bone.add(remote.tool);}remote.setEquipment(remote.tool?1:0);
  };
  const outline=new T.BoxHelper(undefined,0xffff00);outline.material.depthTest=false;outline.renderOrder=999;outline.visible=false;scene.add(outline);
  const transform=new TransformControls(camera,canvas);transform.setMode('translate');transform.setTranslationSnap(null);transform.setSize(.7);const transformHelper=transform.getHelper();scene.add(transformHelper);
  const scaleRoot=new T.Group();scene.add(scaleRoot);
  for(let axis=0;axis<3;axis++)for(const sign of [-1,1]){const mesh=new T.Mesh(new T.SphereGeometry(.22,14,10),new T.MeshBasicMaterial({color:[0xe33c3c,0x3cd64f,0x3984ef][axis],depthTest:false}));mesh.userData={axis,sign};mesh.renderOrder=1001;scaleRoot.add(mesh);handles.push(mesh);}
  const getPart=()=>world.parts.find(p=>p.id===selected);
  function updateSelection(){
    const part=getPart(),mesh=meshes.get(selected);outline.visible=!!part&&!part.locked;
    if(outline.visible){outline.setFromObject(mesh);$('selection-name').textContent=part.name+' · '+part.s.map(n=>+n.toFixed(2)).join(' × ');}else $('selection-name').textContent='No brick selected';
    scaleRoot.visible=outline.visible&&tool==='scale';
    updateScaleHandles(part,mesh);
    if(outline.visible&&tool==='move'&&!drag){if(transform.object!==mesh)transform.attach(mesh);}else if(transform.object)transform.detach();
  }
  function updateScaleHandles(part=getPart(),mesh=meshes.get(selected)){
    if(!scaleRoot.visible||!part||!mesh)return;
    for(const handle of handles){const {axis,sign}=handle.userData;handle.position.set(0,0,0).setComponent(axis,sign*(part.s[axis]/2+.45)).applyQuaternion(mesh.quaternion).add(mesh.position);handle.scale.setScalar(Math.max(.7,camera.position.distanceTo(handle.position)/22));}
  }
  const serialize=()=>JSON.stringify(world);
  const dirty=()=>sharedSync?.pending||$('game-name').value!==game.name;
  function record(before){const edits=buildChanges(JSON.parse(before),world);if(!edits.length)return;undo.push(edits);if(undo.length>70)undo.shift();redo.length=0;sharedSync?.submit(edits);buttons();}
  const buttons=()=>{$('undo').disabled=!undo.length;$('redo').disabled=!redo.length;};
  function rebuildPhysics(){engine.replaceMap(physicsMap());}
  function commit(before){rebuildPhysics();record(before);updateSelection();}
  transform.addEventListener('mouseDown',()=>{gizmoBefore=serialize();gizmoOriginal=getPart()?.p.slice();orbit.enabled=false;});
  transform.addEventListener('objectChange',()=>{if(changing||!transform.object)return;const part=getPart();if(!part)return;const original=gizmoOriginal||part.p;part.p=transform.object.position.toArray().map((n,i)=>original[i]+snap(n-original[i],i===1?.4:grid));transform.object.position.fromArray(part.p);transform.object.updateMatrix();syncPart(part);outline.setFromObject(transform.object);});
  transform.addEventListener('mouseUp',()=>{orbit.enabled=true;if(gizmoBefore){const before=gizmoBefore;gizmoBefore=null;gizmoOriginal=null;commit(before);sharedSync?.resume();}});
  const raycaster=new T.Raycaster(),pointer=new T.Vector2();
  function ray(event){const rect=canvas.getBoundingClientRect();if(document.pointerLockElement===canvas)pointer.set(0,0);else pointer.set((event.clientX-rect.left)/rect.width*2-1,1-(event.clientY-rect.top)/rect.height*2);raycaster.setFromCamera(pointer,camera);return raycaster;}
  const hitWorld=(event,exclude=null)=>pickBuildWorld(engine.physics,ray(event).ray,meshes,engine.terrainRoot,exclude,camera.far);
  function stackPoint(event,part,offset=new T.Vector3()) {
    const hit=hitWorld(event,part.id);if(!hit)return null;
    const normal=hit.normal;if(normal.y<.65)return null;
    const dimensions=new T.Box3().setFromObject(meshes.get(part.id)).getSize(new T.Vector3());
    return [snap(hit.point.x+offset.x-dimensions.x/2,grid)+dimensions.x/2,+(hit.point.y+dimensions.y/2).toFixed(4),snap(hit.point.z+offset.z-dimensions.z/2,grid)+dimensions.z/2];
  }
  function select(id){selected=id;updateSelection();}
  function startDrag(event,part,before,hit,created=false){
    const offset=new T.Vector3().fromArray(part.p).sub(hit.point);offset.y=0;
    drag={kind:'move',id:part.id,before,original:structuredClone(part),offset,plane:new T.Plane(Y.clone(),-part.p[1]),startX:event.clientX,startY:event.clientY,moved:created,created};
    canvas.setPointerCapture(event.pointerId);orbit.enabled=false;select(part.id);
  }
  function editPointer(event,tap=false){
    if(!engine.joined){status('Waiting for the multiplayer connection…',true);return;}
    if(event.pointerType!=='mouse'&&!tap){
      // One-finger drags keep the game's camera behavior. Drag a selected brick or scale handle to edit it.
      const handle=tool==='scale'&&getPart()?ray(event).intersectObjects(handles,false)[0]:null;
      const hit=tool==='move'&&selected?hitWorld(event):null;
      if(!handle&&hit?.object.userData.partId!==selected)return;
    }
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
    const part=world.parts.find(p=>p.id===hit.object.userData.partId);
    if(tool==='delete'){if(!part||part.locked)return;world.parts=world.parts.filter(p=>p!==part);select(null);syncAll();commit(before);play('delete');return;}
    if(tool==='build'){
      if(world.parts.length>=MAX_PARTS){status('This game has reached its brick limit.',true);return;}
      const block={id:crypto.randomUUID(),name:shape===1?'Brick':shape===0?'Ball':'Cylinder',p:[0,0,0],s:shape===1?[4,1.2,2]:[2,2,2],q:[0,0,0,1],shape,color,surface,locked:false};
      const normal=hit.normal;if(normal.y<.65)return;
      block.p=[snap(hit.point.x,grid),+(hit.point.y+block.s[1]/2).toFixed(4),snap(hit.point.z,grid)];world.parts.push(block);syncPart(block);if(tap){select(block.id);commit(before);play('build');}else startDrag(event,block,before,hit,true);return;
    }
    if(!part||part.locked){select(null);return;}
    if(tool==='copy'){
      if(world.parts.length>=MAX_PARTS)return;const copy=structuredClone(part);copy.id=crypto.randomUUID();if(tap){copy.p[1]+=copy.s[1];world.parts.push(copy);syncPart(copy);select(copy.id);commit(before);play('copy');}else{world.parts.push(copy);syncPart(copy);startDrag(event,copy,before,hit,true);}return;
    }
    select(part.id);if(tool==='move'&&!tap)startDrag(event,part,before,hit);
  }
  canvas.addEventListener('pointerdown',event=>editPointer(event),{capture:true});
  editorTap=event=>editPointer(event,true);
  const pointerUpdate=latestPointerUpdate(event=>{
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
  canvas.addEventListener('pointermove',event=>{if(drag)pointerUpdate.push(event);});
  function endDrag(event,cancel=false){if(!drag)return;if(cancel)pointerUpdate.cancel();else pointerUpdate.flush();const old=drag;drag=null;orbit.enabled=true;if(event.pointerId!=null&&canvas.hasPointerCapture(event.pointerId))canvas.releasePointerCapture(event.pointerId);if(cancel){world=JSON.parse(old.before);syncAll();rebuildPhysics();}else{commit(old.before);if(old.created)play(tool==='copy'?'copy':'build');}updateSelection();sharedSync?.resume();}
  canvas.addEventListener('pointerup',event=>endDrag(event));canvas.addEventListener('pointercancel',event=>endDrag(event,true));
  canvas.addEventListener('contextmenu',event=>event.preventDefault());
  function setTool(next){if(drag||transform.dragging)return;tool=next;engine.hud.select(toolNames.indexOf(tool)+1);engine.gameCursor.set('arrow');setHeldTool();engine.editorEquip(tool);updateSelection();play('equip');}
  editorEquip=slot=>setTool(slot?toolNames[slot-1]:'walk');
  document.querySelectorAll('[data-shape]').forEach(button=>button.addEventListener('click',()=>{shape=Number(button.dataset.shape);for(const item of document.querySelectorAll('[data-shape]'))item.setAttribute('aria-pressed',String(item===button));setTool('build');}));
  const palette={'Bright red':'#c4281c','Bright blue':'#0d69ac','Bright yellow':'#f5cd30','Bright green':'#4b974b','Orange':'#da8541','Purple':'#7b2e8d','White':'#f2f3f3','Gray':'#a3a2a5','Black':'#1b2a35','Brown':'#7c5c46','Pink':'#ff98dc','Sand':'#d7c59a'};
  for(const [name,value] of Object.entries(palette)){const button=document.createElement('button');button.title=name;button.setAttribute('aria-label',name);button.style.background=value;button.setAttribute('aria-pressed',String(value===color));button.addEventListener('click',()=>{color=value;for(const item of $('colors').children)item.setAttribute('aria-pressed',String(item===button));const part=getPart();if(part&&!part.locked){const before=serialize();part.color=color;syncPart(part);record(before);}});$('colors').append(button);}
  $('surface').addEventListener('change',()=>{surface=$('surface').value;const part=getPart();if(part&&!part.locked){const before=serialize();part.surface=surface;syncPart(part);record(before);}});
  $('snap').addEventListener('change',()=>{grid=Number($('snap').value);transform.setTranslationSnap(null);});
  $('rotate-brick').addEventListener('click',()=>{const part=getPart();if(!part||part.locked||drag)return;const before=serialize();part.q=new T.Quaternion().setFromAxisAngle(Y,Math.PI/2).multiply(new T.Quaternion().fromArray(part.q)).toArray();syncPart(part);commit(before);});
  function history(back){if(drag||transform.dragging)return;const from=back?undo:redo,to=back?redo:undo;if(!from.length)return;const edits=from.at(-1),change=back?reverseBuildChanges(edits):edits;try{world=applyBuildChanges(world,change);from.pop();to.push(edits);sharedSync.submit(change);selected=null;syncAll();rebuildPhysics();updateSelection();buttons();}catch(error){status('Cannot '+(back?'undo':'redo')+' because another editor changed that brick.',true);}}
  $('undo').onclick=()=>history(true);$('redo').onclick=()=>history(false);
  $('terrain-toggle').onclick=()=>{$('terrain-panel').hidden=!$('terrain-panel').hidden;$('terrain-toggle').setAttribute('aria-expanded',String(!$('terrain-panel').hidden));};
  $('close-terrain').onclick=()=>{$('terrain-panel').hidden=true;$('terrain-toggle').setAttribute('aria-expanded','false');};
  $('generate-terrain').onclick=async()=>{
    if(drag||transform.dragging||busy)return;
    if(!engine.joined){status('Waiting for the multiplayer connection…',true);return;}
    const button=$('generate-terrain');button.disabled=true;status('Generating 3000 × 3000 terrain…');
    try{const before=serialize();world={...world,terrain:newTerrainSpec()};commit(before);await engine.terrainReady;await sharedSync.flush();status('3000 × 3000 terrain generated and saved.');}
    catch(error){status(error.message,true);}finally{button.disabled=false;}
  };
  $('game-name').value=game.name;$('game-name').disabled=!game.canPublish;$('game-name').addEventListener('input',()=>status('Name will update when you publish.'));
  sharedSync=createBuildSync({game,api,onStatus:status,editing:()=>!!drag||!!gizmoBefore,onState:state=>{const next=cleanBuildWorld(state.world);game.revision=state.revision;if($('game-name').value===game.name||!game.canPublish)$('game-name').value=state.name;game.name=state.name;if(serialize()!==JSON.stringify(next)){world=next;syncAll();rebuildPhysics();updateSelection();}saved=JSON.stringify({name:state.name,world:next});}});
  if(buildState)sharedSync.receive(buildState);
  function thumbnail(){
    const originalPosition=camera.position.clone(),originalQuaternion=camera.quaternion.clone(),originalAspect=camera.aspect,originalFar=camera.far,visible=root.visible;
    const bounds=new T.Box3();for(const [id,mesh] of meshes)if(id!=='baseplate')bounds.expandByObject(mesh);
    if(engine.terrainRoot)bounds.expandByObject(engine.terrainRoot);
    if(bounds.isEmpty())bounds.setFromCenterAndSize(new T.Vector3(),new T.Vector3(16,8,16));
    const center=bounds.getCenter(new T.Vector3()),radius=Math.max(12,bounds.getSize(new T.Vector3()).length());
    camera.position.copy(center).add(new T.Vector3(-.7,.65,1).normalize().multiplyScalar(radius));camera.aspect=16/9;camera.far=Math.max(originalFar,radius*2.5);camera.lookAt(center);camera.updateProjectionMatrix();root.visible=false;renderer.autoClear=true;renderer.render(skyScene,camera);renderer.autoClear=false;renderer.render(scene,camera);renderer.autoClear=true;
    const image=document.createElement('canvas');image.width=320;image.height=180;image.getContext('2d').drawImage(canvas,0,0,320,180);const data=image.toDataURL('image/png');
    camera.position.copy(originalPosition);camera.quaternion.copy(originalQuaternion);camera.aspect=originalAspect;camera.far=originalFar;camera.updateProjectionMatrix();root.visible=visible;renderer.autoClear=true;renderer.render(skyScene,camera);renderer.autoClear=false;renderer.render(scene,camera);renderer.autoClear=true;return data;
  }
  $('save-game').hidden=!game.canPublish;
  $('save-game').onclick=async()=>{if(busy||drag||transform.dragging||!game.canPublish)return;busy=true;$('save-game').disabled=true;status('Publishing…');try{await sharedSync.flush();const latest=await api('/'+game.id);sharedSync.receive(latest);await engine.terrainReady;const name=$('game-name').value,worldCopy=structuredClone(latest.world);const result=await api('/'+game.id+'/publish',{method:'POST',body:JSON.stringify({name,world:worldCopy,revision:latest.revision,thumbnail:thumbnail()})});game.revision=result.revision;game.name=name;sharedSync.receive({...latest,name,revision:result.revision});status('Published to Games!');const link=document.createElement('a');link.href=result.url;link.target='_blank';link.rel='noopener';link.textContent='Open game';$('build-status').append(' ',link);}catch(error){status(error.message,true);}finally{busy=false;$('save-game').disabled=false;}};
  $('export-game').onclick=()=>{const blob=new Blob([JSON.stringify({name:$('game-name').value,world},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=($('game-name').value.replace(/[^a-z0-9_-]/gi,'_')||'game')+'.epikblox.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
  $('back-build').onclick=event=>{if(dirty()&&!confirm('Leave without saving your changes?'))event.preventDefault();};
  addEventListener('beforeunload',event=>{if(dirty()){event.preventDefault();event.returnValue='';}});
  $('options-toggle').onclick=()=>{$('brick-panel').hidden=!$('brick-panel').hidden;$('options-toggle').setAttribute('aria-expanded',String(!$('brick-panel').hidden));};
  if(innerWidth<800){$('brick-panel').hidden=true;$('options-toggle').setAttribute('aria-expanded','false');}
  const typing=()=>['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName);
  addEventListener('keydown',event=>{if(typing())return;if((event.ctrlKey||event.metaKey)&&event.code==='KeyS'){event.preventDefault();$('save-game').click();return;}if((event.ctrlKey||event.metaKey)&&['KeyZ','KeyY'].includes(event.code)){event.preventDefault();history(event.code==='KeyZ'&&!event.shiftKey);return;}});
  addEventListener('blur',()=>endDrag({},true));
  updateEditor=()=>{pointerUpdate.flush();if(scaleRoot.visible)updateScaleHandles();};setTool('move');buttons();
  loading?.built();if(!loading)$('build-loading').hidden=true;status('Game loaded. Choose Build to add bricks.');
  const dashboard=mountBuildDashboard($('editor-dashboard'),{game});
  $('edit-together').onclick=()=>{const open=$('team-panel').hidden;$('team-panel').hidden=!open;$('edit-together').setAttribute('aria-expanded',String(open));if(open)dashboard.refresh();};
  $('close-team').onclick=()=>{$('team-panel').hidden=true;$('edit-together').setAttribute('aria-expanded','false');$('edit-together').focus();};
  addEventListener('pagehide',()=>{stopped=true;sharedSync.dispose();dashboard.destroy();transform.dispose();batches.dispose();pickMaterial.dispose();pointerUpdate.cancel();for(const geometry of pickGeometries.values())geometry.dispose();studs.dispose();inlets.dispose();engine.dispose();},{once:true});
}
