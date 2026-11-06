import * as T from 'three';
import {Reflector} from 'three/addons/objects/Reflector.js';
import {iterateWaterTriangles,waterDepthAt} from '/terrain-shape.js';
const waterNormalGLSL=`uniform float epikWaterReady;vec3 epikWaterNormal(vec2 uv){return normalize(vec3(sin(uv.x*7.0+uv.y*2.0)*.08,cos(uv.y*8.0-uv.x)*.08,1.0));}`;
const waterUniforms=()=>({epikWaterReady:{value:1}});

export function createTerrainWater(terrain,{getSky=()=>null,skyScene=null,sunDirection=new T.Vector3(.4,.8,.3),reflectionFPS=20}={}){

 const clock={value:0};
 const positions=[],depths=[];
 for(const tri of iterateWaterTriangles(terrain))for(const p of tri){positions.push(p[0],-p[2],0);depths.push(waterDepthAt(terrain,p[0],p[2]));}
 const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));geometry.setAttribute('waterDepth',new T.Float32BufferAttribute(depths,1));geometry.computeBoundingSphere();
 const water=new Reflector(geometry,{textureWidth:512,textureHeight:512,multisample:0,clipBias:.003,color:0x167bac,shader:{
  name:'EpikBlox supplied water 111',uniforms:{...waterUniforms(clock),suppliedWater111:{value:null},suppliedWaterReady111:{value:0},color:{value:null},tDiffuse:{value:null},textureMatrix:{value:null},time:clock,lightDirection:{value:sunDirection.clone()},reflected:{value:0}},
  vertexShader:`uniform mat4 textureMatrix;uniform float time;attribute float waterDepth;varying vec4 reflectionUV;varying vec3 waterWorld;varying float depth;
   #include <common>
   #include <logdepthbuf_pars_vertex>
   void main(){vec3 p=position;depth=waterDepth;float shore=smoothstep(0.0,3.0,depth);
    p.z+=(sin(p.x*.09+time*1.5)+sin(-p.y*.13+p.x*.025-time*1.1))*.16*shore;
    reflectionUV=textureMatrix*vec4(p,1.0);waterWorld=(modelMatrix*vec4(p,1.0)).xyz;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0);
    #include <logdepthbuf_vertex>
   }`,
  fragmentShader:waterNormalGLSL+`uniform vec3 color;uniform sampler2D suppliedWater111;uniform float suppliedWaterReady111;uniform sampler2D tDiffuse;uniform float time;uniform vec3 lightDirection;uniform float reflected;varying vec4 reflectionUV;varying vec3 waterWorld;varying float depth;
   #include <common>
   #include <logdepthbuf_pars_fragment>
   void main(){
    #include <logdepthbuf_fragment>
    float a=cos(waterWorld.x*.09+time*1.5),b=cos(waterWorld.z*.13+waterWorld.x*.025-time*1.1);
    vec3 rippleNormal=mix(vec3(0.0,0.0,1.0),epikWaterNormal(waterWorld.xz*.05),epikWaterReady);
    float wave=smoothstep(0.0,3.0,depth);vec2 gradient=(vec2(a*.0144+b*.004,b*.0208)+rippleNormal.xy*.3)*wave;
    vec3 normal=normalize(vec3(-gradient.x,1.0,-gradient.y));if(!gl_FrontFacing)normal=-normal;
    vec3 view=normalize(cameraPosition-waterWorld);
    float fresnel=.0204+.9796*pow(1.0-clamp(dot(normal,view),0.0,1.0),5.0);float shore=1.0-smoothstep(0.0,14.0,depth);
    vec4 uv=reflectionUV;uv.xy+=gradient*.025*uv.w;vec3 mirror=texture2DProj(tDiffuse,uv).rgb;
    float daylight=.18+.82*smoothstep(-.05,.3,lightDirection.y);
    vec3 base=mix(color*.58,color,exp(-depth*.07))*daylight*(.97+rippleNormal.y*.045);float strength=fresnel*(.9+.1*shore)*reflected;
    vec3 supplied=texture2D(suppliedWater111,waterWorld.xz/16.0+vec2(time*.003,time*.002)).rgb;
    base=mix(base,supplied*daylight*mix(.65,1.0,exp(-depth*.07)),suppliedWaterReady111*.85);
    vec3 result=mix(base,mirror,clamp(strength,0.0,.72));
    float glint=pow(max(0.0,dot(reflect(-normalize(lightDirection),normal),view)),160.0);result+=vec3(.9,.95,1.0)*glint*.1*daylight;
    float opacity=mix(.62,.92,1.0-exp(-depth*.16));gl_FragColor=vec4(result,mix(opacity,1.0,fresnel));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`
 }});
 water.name='Water';water.rotation.x=-Math.PI/2;water.position.y=terrain.waterLevel+.025;water.renderOrder=2;
 water.material.transparent=true;water.material.depthWrite=false;water.material.side=T.DoubleSide;
 // Retain procedural ripple uniforms after Reflector clones the shader inputs.
 Object.assign(water.material.uniforms,waterUniforms(water.material.uniforms.time));
 const uniforms=water.material.uniforms,capture=water.onBeforeRender;
 const drawingSize=new T.Vector2(),lastPosition=new T.Vector3(Infinity,Infinity,Infinity),lastRotation=new T.Quaternion();
 let last=-Infinity,disposed=false,reflectionFailed=false;
 water.onBeforeRender=function(renderer,scene,camera){
  if(disposed||reflectionFailed)return;
  if(camera.position.y<water.position.y||camera.position.y-terrain.waterLevel>400){uniforms.reflected.value=0;return;}
  if(reflectionFPS>0&&uniforms.time.value-last<1/reflectionFPS)return;
  const moved=camera.position.distanceToSquared(lastPosition)>.25||camera.quaternion.angleTo(lastRotation)>.025;
  if(!moved&&uniforms.time.value-last<1/15)return;
  lastPosition.copy(camera.position);lastRotation.copy(camera.quaternion);
  renderer.getDrawingBufferSize(drawingSize);const scale=Math.min(.75,768/Math.max(drawingSize.x,drawingSize.y));
  const width=Math.max(256,Math.round(drawingSize.x*scale)),height=Math.max(256,Math.round(drawingSize.y*scale)),target=water.getRenderTarget();
  if(target.width!==width||target.height!==height)target.setSize(width,height);
  last=uniforms.time.value;const background=scene.background;scene.background=getSky();
  const reflectionRenderer=Object.create(renderer);
  if(skyScene){reflectionRenderer.render=(world,virtualCamera)=>{const clear=renderer.autoClear;try{renderer.autoClear=true;renderer.render(skyScene,virtualCamera);renderer.autoClear=false;renderer.render(world,virtualCamera);}finally{renderer.autoClear=clear;}};scene.background=null;}
  const previousTarget=renderer.getRenderTarget(),xr=renderer.xr.enabled,shadows=renderer.shadowMap.autoUpdate,visible=this.visible;
  try{capture.call(this,reflectionRenderer,scene,camera);uniforms.reflected.value=1;}
  catch(error){reflectionFailed=true;uniforms.reflected.value=0;console.warn('Water reflection unavailable:',error.message);}
  finally{
    scene.background=background;this.visible=visible;
    renderer.xr.enabled=xr;renderer.shadowMap.autoUpdate=shadows;
    renderer.setRenderTarget(previousTarget);
  }
 };
 return {mesh:water,update(dt){uniforms.time.value+=dt;uniforms.lightDirection.value.copy(sunDirection);},dispose(){disposed=true;water.removeFromParent();water.dispose();geometry.dispose();}};
}
