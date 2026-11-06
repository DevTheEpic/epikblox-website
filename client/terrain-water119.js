import * as T from 'three';
import {Reflector} from 'three/addons/objects/Reflector.js';
import {graphicsProfile} from '/graphics91.js?v=91';
import {TERRAIN119,waterChunks119,depthAt119,waveHeight119} from './terrain119-shape.js';
const vertexShader=`
 uniform mat4 textureMatrix;uniform float time;attribute float waterDepth;
 varying vec4 reflectionUV;varying vec3 waterWorld;varying float depth;
 #include <common>
 #include <logdepthbuf_pars_vertex>
 void main(){vec3 p=position;depth=waterDepth;float shore=smoothstep(0.0,3.0,depth);
  p.z+=(sin(p.x*.13-p.y*.09+time)+.5*sin(-p.y*.17-p.x*.06-time*2.0))*.18*shore;
  reflectionUV=textureMatrix*vec4(p,1.0);waterWorld=(modelMatrix*vec4(p,1.0)).xyz;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0);
  #include <logdepthbuf_vertex>
 }`;
const fragmentShader=`
 uniform vec3 color;uniform sampler2D tDiffuse;uniform float time;uniform vec3 lightDirection;uniform float reflected;uniform float underwater;
 varying vec4 reflectionUV;varying vec3 waterWorld;varying float depth;
 #include <common>
 #include <logdepthbuf_pars_fragment>
 void main(){
  #include <logdepthbuf_fragment>
  vec2 p=waterWorld.xz;float shore=smoothstep(0.0,3.0,depth);
  float a=cos(p.x*.13+p.y*.09+time),b=cos(p.y*.17-p.x*.06-time*2.0);
  vec2 gradient=vec2(a*.13-b*.03,a*.09+b*.085)*.18*shore;
  // Small ripples use integer phase frequencies so the entire pattern loops in 8 s.
  gradient+=vec2(cos(p.x*1.7+p.y*.6+time*3.0),sin(p.y*1.4-p.x*.7-time*2.0))*.035*shore;
  gradient+=vec2(sin(p.x*3.3+p.y*2.2-time*4.0),cos(p.y*3.1-p.x*1.8+time*5.0))*.012*shore;
  vec3 n=normalize(vec3(-gradient.x,1.0,-gradient.y));if(!gl_FrontFacing)n=-n;
  vec3 view=normalize(cameraPosition-waterWorld);float fresnel=.02+.98*pow(1.0-clamp(dot(n,view),0.0,1.0),5.0);
  vec4 uv=reflectionUV;uv.xy+=gradient*.018*uv.w;
  float daylight=.22+.78*smoothstep(-.05,.3,lightDirection.y);
  vec3 base=mix(color*.48,color,exp(-depth*.07))*daylight;
  base*=.97+gradient.y*.3;
  vec3 result=mix(base,texture2DProj(tDiffuse,uv).rgb,clamp(fresnel*reflected,0.0,.72));
  float highlight=pow(max(0.0,dot(reflect(-normalize(lightDirection),n),view)),110.0);
  result+=vec3(.9,.95,1.0)*highlight*.08*daylight;
  float opacity=mix(.48,.9,1.0-exp(-depth*.13));
  // Water meets the identical clipped land edge; only the shallow edge fades.
  opacity=mix(opacity,1.0,fresnel)*smoothstep(0.0,.65,depth);
  gl_FragColor=vec4(mix(result,color*.62,underwater*.65),mix(opacity,1.0,underwater));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
 }`;
export async function createWater119(terrain,scene,{getSky=()=>null,skyScene=null,sunDirection=new T.Vector3(.4,.8,.3),reflectionFPS=15}={}){
 const group=new T.Group();group.name='Connected water';const meshes=[];
 if(!Number.isFinite(terrain.waterLevel))return {group,update(){},dispose(){group.removeFromParent();}};
 const helperGeometry=new T.PlaneGeometry(1,1),helper=new Reflector(helperGeometry,{textureWidth:256,textureHeight:256,multisample:0,clipBias:.003,color:0x237fae,shader:{name:'EpikBlox continuous water 119',uniforms:{color:{value:null},tDiffuse:{value:null},textureMatrix:{value:null},time:{value:0},lightDirection:{value:sunDirection.clone()},reflected:{value:0},underwater:{value:0}},vertexShader,fragmentShader}});
 helper.visible=false;helper.rotation.x=-Math.PI/2;helper.position.y=terrain.waterLevel+.015;group.add(helper);
 const material=helper.material;material.transparent=true;material.depthWrite=false;material.side=T.DoubleSide;material.name='EpikBlox seamless water';
 const u=material.uniforms,capture=helper.onBeforeRender,visible=[];
 let elapsed=0,lastCapture=-Infinity,capturing=false,disposed=false,failed=false,underwater=false;
 const color=new T.Color(0x237fae),fog=new T.Fog(color,0,85);let previousFog=scene.fog,previousBackground=null,previousSky=true;
 function restore(){scene.fog=scene.userData.ambienceFog||previousFog;scene.background=previousBackground;if(skyScene)skyScene.visible=previousSky;}
 function reflect(renderer,world,camera){
  const profile=graphicsProfile(renderer);
  if(disposed||failed||capturing||!profile.reflections||camera.position.y<helper.position.y||camera.position.y-terrain.waterLevel>400){u.reflected.value=0;return;}
  const fps=Math.min(reflectionFPS,profile.reflectionFPS,20);if(fps<=0){u.reflected.value=0;return;}if(elapsed-lastCapture<1/fps)return;
  lastCapture=elapsed;capturing=true;const target=helper.getRenderTarget(),size=Math.min(profile.reflectionSize,768);if(target.width!==size)target.setSize(size,size);
  const background=world.background,previousTarget=renderer.getRenderTarget(),xr=renderer.xr.enabled,shadows=renderer.shadowMap.autoUpdate;
  for(let i=0;i<meshes.length;i++){visible[i]=meshes[i].visible;meshes[i].visible=false;}
  const proxy=Object.create(renderer);world.background=getSky();
  if(skyScene){proxy.render=(s,c)=>{const clear=renderer.autoClear;try{renderer.autoClear=true;renderer.render(skyScene,c);renderer.autoClear=false;renderer.render(s,c);}finally{renderer.autoClear=clear;}};world.background=null;}
  try{capture.call(helper,proxy,world,camera);u.reflected.value=1;}
  catch(error){failed=true;u.reflected.value=0;console.warn('Water reflection unavailable:',error.message);}
  finally{world.background=background;helper.visible=false;for(let i=0;i<meshes.length;i++)meshes[i].visible=visible[i];renderer.xr.enabled=xr;renderer.shadowMap.autoUpdate=shadows;renderer.setRenderTarget(previousTarget);capturing=false;}
 }
 try{
  for(const chunk of waterChunks119(terrain)){
   const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.BufferAttribute(chunk.position,3));geometry.setAttribute('waterDepth',new T.BufferAttribute(chunk.waterDepth,1));geometry.setIndex(new T.BufferAttribute(chunk.index,1));geometry.computeBoundingSphere();geometry.boundingSphere.radius+=TERRAIN119.waveHeight*1.5;
   const mesh=new T.Mesh(geometry,material);mesh.name=meshes.length?'Water chunk':'Water';mesh.rotation.copy(helper.rotation);mesh.position.copy(helper.position);mesh.renderOrder=2;mesh.onBeforeRender=reflect;meshes.push(mesh);group.add(mesh);
   if(meshes.length%8===0)await new Promise(resolve=>setTimeout(resolve,0));
  }
 }catch(error){for(const m of meshes)m.geometry.dispose();helper.dispose();helperGeometry.dispose();throw error;}
 return {group,meshes,uniforms:u,update(dt,camera){
  if(disposed)return;elapsed+=Math.max(0,Math.min(Number.isFinite(dt)?dt:0,.1));u.time.value=(elapsed%TERRAIN119.waterPeriod)*2*Math.PI/TERRAIN119.waterPeriod;u.lightDirection.value.copy(sunDirection);
  if(!camera)return;const p=camera.position,depth=depthAt119(terrain,p.x,p.z),surface=terrain.waterLevel+.015+waveHeight119(p.x,p.z,elapsed,depth),next=depth>0&&p.y<surface+(underwater?.08:-.08);
  if(next&&!underwater){previousFog=scene.fog;previousBackground=scene.background;previousSky=skyScene?.visible??true;}
  if(!next&&underwater)restore();underwater=next;u.underwater.value=Number(next);scene.userData.underwater119=scene.userData.underwater106=next;
  if(next){scene.fog=fog;scene.background=color;if(skyScene)skyScene.visible=false;}
 },dispose(){if(disposed)return;disposed=true;if(underwater)restore();delete scene.userData.underwater119;delete scene.userData.underwater106;group.removeFromParent();for(const m of meshes)m.geometry.dispose();helper.dispose();helperGeometry.dispose();}};
}
