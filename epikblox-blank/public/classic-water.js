import * as T from 'three';

export const WATER_FRAMES=25,WATER_FPS=12;
// 25 archived RealWave frames, each 128px with a periodic one-pixel gutter.
export function waterFrameAt(seconds){
 const frame=Math.max(0,seconds)*WATER_FPS;
 return {first:Math.floor(frame)%WATER_FRAMES,next:(Math.floor(frame)+1)%WATER_FRAMES,mix:frame%1};
}
export const waterNormalGLSL=`uniform sampler2D epikWaterAtlas;
uniform float epikWaterTime;
uniform float epikWaterReady;
vec3 epikWaterFrame(vec2 uv,float frame){
 vec2 tile=vec2(mod(frame,5.0),floor(frame/5.0));
 return texture2D(epikWaterAtlas,(tile*130.0+1.5+fract(uv)*128.0)/650.0).rgb*2.0-1.0;
}
vec3 epikWaterNormal(vec2 uv){
 float frame=mod(epikWaterTime*12.0,25.0),first=floor(frame);
 vec2 xy=mix(epikWaterFrame(uv,first).xy,epikWaterFrame(uv,mod(first+1.0,25.0)).xy,fract(frame));
 return normalize(vec3(xy,sqrt(max(.001,1.0-dot(xy,xy)))));
}`;
const flat=new T.DataTexture(new Uint8Array([128,128,255,255]),1,1);
flat.needsUpdate=true;
const atlas={value:flat},ready={value:0},time={value:0};
let task;
export function loadWaterNormals(){
 task ||= new T.TextureLoader().loadAsync('/textures/2013/water-normal-atlas.png?v=1').then(texture=>{
  texture.flipY=false;texture.colorSpace=T.NoColorSpace;
  texture.minFilter=texture.magFilter=T.LinearFilter;texture.generateMipmaps=false;
  texture.needsUpdate=true;atlas.value=texture;ready.value=1;return texture;
 }).catch(error=>{task=null;throw error;});
 return task;
}
export function waterUniforms(clock=time){return {epikWaterAtlas:atlas,epikWaterReady:ready,epikWaterTime:clock};}
export function animateWaterMaterial(material){
 material.onBeforeRender=()=>{time.value=performance.now()/1000;};
 material.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,waterUniforms());
  shader.fragmentShader=waterNormalGLSL+shader.fragmentShader.replace('#include <normal_fragment_maps>',T.ShaderChunk.normal_fragment_maps.replaceAll('texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0','epikWaterNormal(vNormalMapUv)')+'\n// epik normal ready');
 };
 material.customProgramCacheKey=()=> 'classic-2013-animated-water-v1';
 return material;
}
