import * as T from 'three';
import {Reflector} from 'three/addons/objects/Reflector.js';
import {waterTriangles,waterDepthAt} from './terrain-shape.js';

export function createTerrainWater(terrain,{getSky=()=>null,sunDirection=new T.Vector3(.4,.8,.3)}={}){
 const positions=[],depths=[];
 for(const tri of waterTriangles(terrain))for(const p of tri){positions.push(p[0],-p[2],0);depths.push(waterDepthAt(terrain,p[0],p[2]));}
 const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));geometry.setAttribute('waterDepth',new T.Float32BufferAttribute(depths,1));geometry.computeBoundingSphere();
 const water=new Reflector(geometry,{textureWidth:256,textureHeight:256,multisample:0,clipBias:.003,color:0x2586bb,shader:{
  name:'Epik water',uniforms:{color:{value:null},tDiffuse:{value:null},textureMatrix:{value:null},time:{value:0},lightDirection:{value:sunDirection.clone()},reflected:{value:0}},
  vertexShader:`uniform mat4 textureMatrix;uniform float time;attribute float waterDepth;varying vec4 reflectionUV;varying vec3 waterWorld;varying float depth;
   #include <common>
   #include <logdepthbuf_pars_vertex>
   void main(){vec3 p=position;depth=waterDepth;float shore=smoothstep(0.0,3.0,depth);
    p.z+=(sin(p.x*.09+time*1.5)+sin(-p.y*.13+p.x*.025-time*1.1))*.16*shore;
    reflectionUV=textureMatrix*vec4(p,1.0);waterWorld=(modelMatrix*vec4(p,1.0)).xyz;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0);
    #include <logdepthbuf_vertex>
   }`,
  fragmentShader:`uniform vec3 color;uniform sampler2D tDiffuse;uniform float time;uniform vec3 lightDirection;uniform float reflected;varying vec4 reflectionUV;varying vec3 waterWorld;varying float depth;
   #include <common>
   #include <logdepthbuf_pars_fragment>
   void main(){
    #include <logdepthbuf_fragment>
    vec2 ripple=vec2(cos(waterWorld.x*.09+time*1.5),sin(waterWorld.z*.13+waterWorld.x*.025-time*1.1));
    vec3 normal=normalize(vec3(-ripple.x*.11,1.0,-ripple.y*.09));vec3 view=normalize(cameraPosition-waterWorld);
    float fresnel=pow(1.0-clamp(dot(normal,view),0.0,1.0),3.0);float shore=1.0-smoothstep(0.0,14.0,depth);
    vec4 uv=reflectionUV;uv.xy+=ripple*.002*uv.w;vec3 mirror=texture2DProj(tDiffuse,uv).rgb;
    float daylight=.18+.82*smoothstep(-.05,.3,lightDirection.y);
    vec3 base=mix(color*.55,color,exp(-depth*.035))*daylight;float strength=(.18+.38*shore+.32*fresnel)*reflected;
    vec3 result=mix(base,mirror,clamp(strength,0.0,.82));
    float glint=pow(max(0.0,dot(reflect(-normalize(lightDirection),normal),view)),85.0);result+=vec3(.7,.85,1.0)*glint*.35*daylight;
    gl_FragColor=vec4(result,mix(.48,.82,smoothstep(0.0,10.0,depth)));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
   }`
 }});
 water.name='Water';water.rotation.x=-Math.PI/2;water.position.y=terrain.waterLevel+.025;water.renderOrder=2;
 water.material.transparent=true;water.material.depthWrite=false;water.material.side=T.DoubleSide;
 const uniforms=water.material.uniforms,capture=water.onBeforeRender;
 let last=-Infinity,disposed=false;
 water.onBeforeRender=function(renderer,scene,camera){
  if(disposed||camera.position.y<terrain.waterLevel||uniforms.time.value-last<.1)return;
  const p=camera.position,near=[ [0,0],[55,0],[-55,0],[0,55],[0,-55] ].some(([x,z])=>waterDepthAt(terrain,p.x+x,p.z+z)>0);
  if(!near||p.y-terrain.waterLevel>140)return;
  last=uniforms.time.value;const background=scene.background;scene.background=getSky();
  try{capture.call(this,renderer,scene,camera);uniforms.reflected.value=1;}finally{scene.background=background;}
 };
 return {mesh:water,update(dt){uniforms.time.value+=dt;uniforms.lightDirection.value.copy(sunDirection);},dispose(){disposed=true;water.removeFromParent();water.dispose();geometry.dispose();}};
}
