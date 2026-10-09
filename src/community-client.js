import {SURFACE_ATLAS_URL,createSurfaceTexture} from '../epikblox-blank/public/surface-atlas.js';
import {applySurfaceMaterial} from '../epikblox-blank/public/surface-shader.js';
import * as T from 'three';
import R from '@dimforge/rapier3d-compat';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {Physics,STEP,WALK_SPEED} from '../epikblox-blank/public/physics.js';
import {createMobileControls} from '../epikblox-blank/public/mobile-controls.js';
import {attachRightDragCamera} from '../epikblox-blank/public/right-drag-camera.js';
import {attachCameraZoom} from '../epikblox-blank/public/camera-zoom.js';
import {isFirstPerson} from '../epikblox-blank/public/first-person.js';
import {createAvatarSurfaces,setAvatarFace,setAvatarClothing} from '../epikblox-blank/public/avatar-surfaces.js';
import {loadCreationInfos} from '../epikblox-blank/public/creations.js';
import {prepareAccessories,attachAccessories,attachCreationAccessories} from '../epikblox-blank/public/accessories.js';
import {createBustusOverride} from '../epikblox-blank/public/bustus-override.js';
import {cleanBuildWorld} from './build-model.js';
import {partGeometry} from './build-geometry.js';

export async function startCommunityGame(game,user={}){
 const world=cleanBuildWorld(game.world),host=document.getElementById('community-viewport'),scene=new T.Scene();scene.background=new T.Color('#a7c9e5');scene.fog=new T.Fog('#a7c9e5',250,900);
 const renderer=new T.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;renderer.outputColorSpace=T.SRGBColorSpace;host.replaceChildren(renderer.domElement);
 const camera=new T.PerspectiveCamera(65,1,.03,1200),orbit=new OrbitControls(camera,renderer.domElement);orbit.enablePan=false;orbit.enableDamping=false;orbit.minDistance=.05;orbit.maxDistance=120;orbit.maxPolarAngle=Math.PI-.01;orbit.mouseButtons={LEFT:null,MIDDLE:T.MOUSE.DOLLY,RIGHT:null};orbit.touches={ONE:null,TWO:T.TOUCH.DOLLY_ROTATE};
 const first=()=>isFirstPerson(camera,orbit),removeCamera=attachRightDragCamera(renderer.domElement,camera,orbit,{isFirstPerson:first}),removeZoom=attachCameraZoom(renderer.domElement,camera,orbit);
 scene.add(new T.AmbientLight(0xffffff,.9));const sun=new T.DirectionalLight(0xffffff,1.5);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);Object.assign(sun.shadow.camera,{left:-90,right:90,top:90,bottom:-90,near:1,far:300});sun.shadow.normalBias=.03;sun.shadow.bias=-.0002;scene.add(sun,sun.target);
 await R.init();const physics=new Physics(R,{version:3,spawns:[world.spawn],parts:world.parts.map(p=>({...p,solid:true,anchored:true,alpha:1}))}),mine=physics.add('community',world.spawn);
 const [avatar,image]=await Promise.all([new GLTFLoader().loadAsync('/src/Avatar-2008.glb'),new T.ImageLoader().loadAsync(SURFACE_ATLAS_URL)]);
 const texture=section=>createSurfaceTexture(image,section);
 const studs=texture(0),inlets=texture(1),materialCache=new Map();
 for(const part of world.parts){const key=part.color+part.surface;if(!materialCache.has(key)){const plain=new T.MeshPhongMaterial({color:part.color,shininess:16});const surface=map=>applySurfaceMaterial(plain.clone(),map);materialCache.set(key,[plain,plain,part.surface==='studs'?surface(studs):plain,part.surface==='studs'?surface(inlets):plain,plain,plain]);}const mats=materialCache.get(key),mesh=new T.Mesh(partGeometry(part),part.shape===1?mats:mats[0]);mesh.position.fromArray(part.p);mesh.quaternion.fromArray(part.q);mesh.castShadow=true;mesh.receiveShadow=true;scene.add(mesh);}
 const model=avatar.scene,root=new T.Group(),parts={},colors={head:'#f5cd30',torso:'#0d69ac',leftarm:'#f5cd30',rightarm:'#f5cd30',leftleg:'#4b974b',rightleg:'#4b974b',...user.data?.bodyColors};root.add(model);scene.add(root);
 model.traverse(node=>{if(node.isLight)node.visible=false;if(!node.isMesh)return;const name=node.name.toLowerCase().replace(/[^a-z]/g,'');node.material=new T.MeshPhongMaterial({color:colors[name]||'#aaa',shininess:15});node.castShadow=true;node.receiveShadow=true;node.frustumCulled=false;if(colors[name])parts[name]=node;});
 root.updateMatrixWorld(true);const bounds=new T.Box3().setFromObject(model);model.scale.multiplyScalar(6/bounds.getSize(new T.Vector3()).y);bounds.setFromObject(model);const center=bounds.getCenter(new T.Vector3());model.position.sub(new T.Vector3(center.x,bounds.min.y,center.z));root.updateMatrixWorld(true);
 const decorate=await createAvatarSurfaces();decorate(model,parts);await prepareAccessories();attachAccessories(model,parts,user.data?.equippedItems);await Promise.all([attachCreationAccessories(model,parts,user.data?.equippedItems),setAvatarFace(parts,user.data?.face),loadCreationInfos(user.data?.equippedItems).then(infos=>setAvatarClothing(parts,infos))]);const override=await createBustusOverride();await override.apply(root,parts,user.username,user.data?.avatarMaterial);
 const mixer=new T.AnimationMixer(model),actions={};for(const clip of avatar.animations){const action=mixer.clipAction(clip);const loop=['Idle','Walk','Climb'].includes(clip.name);action.setLoop(loop?T.LoopRepeat:T.LoopOnce,loop?Infinity:1);action.clampWhenFinished=!loop;actions[clip.name]=action;}
 const keys=new Set(),stick=new T.Vector2(),mobile=createMobileControls((x,y)=>stick.set(x,y));let pendingJump=false,action=null;
 const keydown=event=>{if(event.code==='Space'){event.preventDefault();if(!event.repeat)pendingJump=true;}if(['KeyW','KeyA','KeyS','KeyD'].includes(event.code))event.preventDefault();keys.add(event.code);},keyup=event=>keys.delete(event.code),blur=()=>{keys.clear();stick.set(0,0);pendingJump=false;};addEventListener('keydown',keydown);addEventListener('keyup',keyup);addEventListener('blur',blur);
 document.getElementById('community-respawn').onclick=()=>physics.place(mine,world.spawn);
 const resize=()=>{renderer.setSize(innerWidth,innerHeight);camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();};addEventListener('resize',resize);resize();root.position.fromArray(world.spawn);orbit.target.copy(root.position).add(new T.Vector3(0,5,0));camera.position.copy(orbit.target).add(new T.Vector3(0,6,-18));orbit.update();host.hidden=false;document.getElementById('community-hud').hidden=false;
 let last=performance.now(),accumulator=0;
 renderer.setAnimationLoop(now=>{const dt=Math.min((now-last)/1000,.08);last=now;if(document.hidden){accumulator=0;return;}const azimuth=orbit.getAzimuthalAngle(),x=Number(keys.has('KeyD'))-Number(keys.has('KeyA'))+stick.x,z=Number(keys.has('KeyS'))-Number(keys.has('KeyW'))+stick.y,direction=new T.Vector3(x*Math.cos(azimuth)+z*Math.sin(azimuth),0,-x*Math.sin(azimuth)+z*Math.cos(azimuth)).clampLength(0,1);
 accumulator+=dt;while(accumulator>=STEP){accumulator-=STEP;physics.input(mine,{x:direction.x,z:direction.z,j:mobile.takeJump()||pendingJump,lookYaw:first()?Math.atan2(-Math.sin(azimuth),-Math.cos(azimuth)):undefined});pendingJump=false;physics.step();if(physics.events.some(event=>event.name==='void'))physics.place(mine,world.spawn);}
 root.position.copy(mine.body.translation());root.quaternion.copy(mine.body.rotation());const next=actions[mine.state]||actions.Idle;if(next!==action){action?.fadeOut(.25);next?.reset().fadeIn(.25).play();action=next;}if(mine.state==='Walk')action?.setEffectiveTimeScale(Math.max(.3,mine.speed/WALK_SPEED));mixer.update(dt);const target=root.position.clone().add(new T.Vector3(0,5,0));camera.position.add(target.clone().sub(orbit.target));orbit.target.copy(target);orbit.update();root.visible=!first();sun.position.copy(root.position).add(new T.Vector3(-50,100,-40));sun.target.position.copy(root.position);renderer.render(scene,camera);});
 addEventListener('pagehide',()=>{renderer.setAnimationLoop(null);removeCamera();removeZoom();mobile.destroy?.();orbit.dispose();override.restore(root);physics.world.free();removeEventListener('keydown',keydown);removeEventListener('keyup',keyup);removeEventListener('blur',blur);removeEventListener('resize',resize);renderer.dispose();},{once:true});
}
