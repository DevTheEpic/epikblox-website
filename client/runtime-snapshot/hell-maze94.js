import * as T from 'three';
import {CELL94,makeMaze94,cellOpen94,move94,random94} from './hell-maze94-core.js?v=94';
import {createHellAudio94} from './hell-audio94.js?v=95';
import {paintScreenNoise93} from './screen-effects93.js?v=93';
const css=`
#hell-world94{position:fixed;inset:0;z-index:7;background:#000;touch-action:none}
#hell-world94 canvas{display:block;width:100%;height:100%;outline:none;touch-action:none}
.epik-hell94 #classic-hud{filter:sepia(.65) saturate(1.6);text-shadow:2px 0 #a00,-1px 0 #111}
.epik-hell94 #classic-hud .epik-core-icon{filter:sepia(1) saturate(4) hue-rotate(305deg)}
.epik-hell94[data-hell-glitch=true] #classic-hud{animation:hell-gui94 .7s steps(2,end) 2}
@keyframes hell-gui94{0%,100%{transform:translateX(0);filter:sepia(.65) saturate(1.6)}30%{transform:translateX(3px) skewX(.4deg);filter:sepia(.7) saturate(2)}60%{transform:translateX(-3px);text-shadow:5px 0 #a00,-4px 0 #555}}
@media(prefers-reduced-motion:reduce){.epik-hell94[data-hell-glitch=true] #classic-hud{animation:none}}
`;
export async function createHellMaze94(runtime,doc=document,{seed=94,signal,engine=T}={}){
 const win=doc.defaultView,maze=makeMaze94(seed),point={...maze.start},keys=new Set(),geometries=new Set(),materials=new Set(),textures=new Set(),cleanup=[];
 let stopped=false,audio=null,frame=0,last=0,time=0,walked=0,lastTexture=-1,drag=null,moveTouch=null,yaw=cellOpen94(maze,1,2)?Math.PI:-Math.PI/2,pitch=0,glitchTimer;
 const stick={x:0,z:0},reduced=!!win.matchMedia?.('(prefers-reduced-motion:reduce)').matches,low=(runtime.graphics?.profile?.level||5)<=3;
 const root=doc.createElement('div');root.id='hell-world94';root.setAttribute('aria-label','Hell World maze');
 const style=doc.createElement('style');style.textContent=css;
 const clearKeys=()=>{keys.clear();drag=null;moveTouch=null;stick.x=stick.z=0;};
 let renderer,canvas,nativeRender,pausedRender;const audioAbort=new win.AbortController();
 function dispose(){if(stopped)return;stopped=true;win.cancelAnimationFrame(frame);win.clearTimeout(glitchTimer);audioAbort.abort();audio?.dispose();cleanup.forEach(fn=>fn());clearKeys();if(pausedRender&&runtime.renderer?.render===pausedRender)runtime.renderer.render=nativeRender;runtime.setHorrorInput94?.(false);root.remove();style.remove();doc.documentElement.classList.remove('epik-hell94');delete doc.documentElement.dataset.hellGlitch;for(const t of textures)t.dispose();for(const m of materials)m.dispose();for(const g of geometries)g.dispose();renderer?.dispose();renderer?.forceContextLoss?.();canvas?.remove();}
 try{
 renderer=new engine.WebGLRenderer({antialias:!low,alpha:false,powerPreference:'low-power'});
 canvas=renderer.domElement;canvas.tabIndex=0;canvas.setAttribute('aria-label','Horror maze. W A S D to move; arrows to turn. On touch screens drag the left side to move and the right side to look.');root.append(canvas);
 doc.head.append(style);doc.body.append(root);doc.documentElement.classList.add('epik-hell94');
 renderer.setPixelRatio(Math.min(win.devicePixelRatio||1,low?1:1.25));renderer.outputColorSpace=engine.SRGBColorSpace;
 const scene=new engine.Scene();scene.background=new engine.Color(0);scene.fog=new engine.FogExp2(0x000000,.14);
 const camera=new engine.PerspectiveCamera(75,1,.08,55);camera.rotation.order='YXZ';camera.position.set(point.x,1.72,point.z);
 const ownG=g=>(geometries.add(g),g),ownM=m=>(materials.add(m),m);
 const noise=doc.createElement('canvas');noise.width=240;noise.height=160;const ctx=noise.getContext('2d'),texture=new engine.CanvasTexture(noise);texture.colorSpace=engine.SRGBColorSpace;texture.wrapS=texture.wrapT=engine.RepeatWrapping;texture.minFilter=texture.magFilter=engine.NearestFilter;texture.generateMipmaps=false;texture.repeat.set(1,4.5);textures.add(texture);
 // Exactly the original screen effect's pixel palette and scatter, on actual walls.
 const drawNoise=()=>{paintScreenNoise93(ctx,240,160,random94(seed+Math.floor(time/.6)));texture.needsUpdate=true;lastTexture=time;};drawNoise();
 const wallMaterial=ownM(new engine.MeshBasicMaterial({map:texture,color:0xffffff,toneMapped:false}));
 const box=ownG(new engine.BoxGeometry(CELL94,12,CELL94)),solid=maze.cells.reduce((n,v)=>n+v,0),walls=new engine.InstancedMesh(box,wallMaterial,solid),matrix=new engine.Matrix4();walls.name='StaticMazeWalls95';let idx=0;
 for(let z=0;z<maze.size;z++)for(let x=0;x<maze.size;x++)if(maze.cells[z*maze.size+x]){matrix.makeTranslation((x+.5)*CELL94,6,(z+.5)*CELL94);walls.setMatrixAt(idx++,matrix);}walls.instanceMatrix.needsUpdate=true;scene.add(walls);
 const floor=new engine.Mesh(ownG(new engine.PlaneGeometry(maze.size*CELL94,maze.size*CELL94)),ownM(new engine.MeshBasicMaterial({color:0x000000,toneMapped:false})));floor.name='BlackMazeFloor95';floor.rotation.x=-Math.PI/2;floor.position.set(maze.size*CELL94/2,0,maze.size*CELL94/2);scene.add(floor);
 nativeRender=runtime.renderer?.render;pausedRender=()=>{};if(nativeRender)runtime.renderer.render=pausedRender;runtime.setHorrorInput94?.(true);
 const listen=(target,type,fn,options)=>{target.addEventListener(type,fn,options);cleanup.push(()=>target.removeEventListener(type,fn,options));};
 function glitch(){doc.documentElement.dataset.hellGlitch='true';win.clearTimeout(glitchTimer);glitchTimer=win.setTimeout(()=>delete doc.documentElement.dataset.hellGlitch,1500);}
 const editing=()=>runtime.hud?.menu?.open||/^(INPUT|TEXTAREA|SELECT)$/.test(doc.activeElement?.tagName)||doc.activeElement?.isContentEditable;
 function keydown(e){audio?.resume();if(e.key==='Escape'){clearKeys();glitch();return;}if(editing()||e.ctrlKey||e.altKey||e.metaKey)return;if(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code)){e.preventDefault();e.stopImmediatePropagation();keys.add(e.code);}}
 listen(win,'keydown',keydown,true);listen(win,'keyup',e=>keys.delete(e.code),true);listen(win,'blur',clearKeys);
 listen(canvas,'pointerdown',e=>{audio?.resume();if(editing())return;e.preventDefault();if(e.pointerType==='touch'&&e.clientX<win.innerWidth*.5&&!moveTouch)moveTouch={id:e.pointerId,x:e.clientX,y:e.clientY};else if(!drag)drag={id:e.pointerId,x:e.clientX,y:e.clientY};canvas.setPointerCapture?.(e.pointerId);canvas.focus({preventScroll:true});});
 listen(canvas,'pointermove',e=>{if(editing()){clearKeys();return;}if(moveTouch?.id===e.pointerId){const x=e.clientX-moveTouch.x,z=e.clientY-moveTouch.y,d=Math.hypot(x,z);if(d<6){stick.x=stick.z=0;}else{const scale=Math.min(1,(d-6)/54)/d;stick.x=x*scale;stick.z=z*scale;}}else if(drag?.id===e.pointerId){yaw-=(e.clientX-drag.x)*.004;pitch=Math.max(-1,Math.min(1,pitch-(e.clientY-drag.y)*.003));drag.x=e.clientX;drag.y=e.clientY;}});
 const releasePointer=e=>{if(moveTouch?.id===e.pointerId){moveTouch=null;stick.x=stick.z=0;}if(drag?.id===e.pointerId)drag=null;};for(const event of ['pointerup','pointercancel','lostpointercapture'])listen(canvas,event,releasePointer);
 listen(doc,'click',e=>{const b=e.target.closest?.('#classic-menu-dialog button');if(b&&/leave|reset/i.test(b.textContent))glitch();},true);
 function resize(){renderer.setSize(win.innerWidth,win.innerHeight);camera.aspect=win.innerWidth/win.innerHeight;camera.updateProjectionMatrix();}listen(win,'resize',resize);resize();
 listen(doc,'visibilitychange',()=>{clearKeys();audio?.mute(doc.hidden);last=0;});
 audio=await createHellAudio94(runtime.listener,{signal:audioAbort.signal});
 function tick(now){if(stopped)return;frame=win.requestAnimationFrame(tick);if(doc.hidden){last=0;return;}if(last&&now-last<1000/(low?24:30))return;const dt=last?Math.min(.08,(now-last)/1000):0;last=now;time+=dt;
  const before={...point};if(editing())clearKeys();else{yaw+=(Number(keys.has('ArrowLeft'))-Number(keys.has('ArrowRight')))*dt*1.7;let x=Number(keys.has('KeyD'))-Number(keys.has('KeyA'))+stick.x,z=Number(keys.has('KeyS')||keys.has('ArrowDown'))-Number(keys.has('KeyW')||keys.has('ArrowUp'))+stick.z;const length=Math.max(1,Math.hypot(x,z));x/=length;z/=length;move94(maze,point,(x*Math.cos(yaw)+z*Math.sin(yaw))*dt*3.4,(-x*Math.sin(yaw)+z*Math.cos(yaw))*dt*3.4);}
  const travel=Math.hypot(point.x-before.x,point.z-before.z);walked+=travel;if(walked>1.55){walked%=1.55;audio?.step();}
  camera.position.set(point.x,1.72+(reduced?0:Math.sin(walked/1.55*Math.PI*2)*Math.min(travel*1.2,.035)),point.z);camera.rotation.set(pitch,yaw,reduced?0:Math.sin(time*.21)*.006,'YXZ');
  if(!reduced){scene.fog.density=.14+.012*Math.sin(time*.27);texture.offset.set(Math.sin(time*.16)*.04,time*.006);if(time-lastTexture>=.6)drawNoise();}
  renderer.render(scene,camera);
 }
 if(signal?.aborted){dispose();return {dispose};}if(signal)listen(signal,'abort',dispose,{once:true});frame=win.requestAnimationFrame(tick);glitch();audio?.resume();
 return {dispose,scene,camera,renderer,maze,get position(){return {...point};},get audioPlaying(){return audio?.playing===true;}};
 }catch(error){dispose();throw error;}
}
