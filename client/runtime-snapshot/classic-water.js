import {bounded} from './asset-loading.js';
import * as T from 'three';

export const WATER_FRAMES=25,WATER_FPS=12;
// 25 archived RealWave frames, each 128px with a periodic one-pixel gutter.
export function waterFrameAt(seconds){
 const frame=Math.max(0,seconds)*WATER_FPS;
 return {first:Math.floor(frame)%WATER_FRAMES,next:(Math.floor(frame)+1)%WATER_FRAMES,mix:frame%1};
}
// Shade the same archived normals when a browser cannot create a WebGL context.
// The output is neutral gray so multiplying it preserves the selected skin color.
export function waterShadingPixels(atlas,width,frame){
 const pixels=new Uint8ClampedArray(128*128*4),ox=(frame%5)*130+1,oy=Math.floor(frame/5)*130+1;
 for(let y=0;y<128;y++)for(let x=0;x<128;x++){
  const source=((oy+y)*width+ox+x)*4,target=(y*128+x)*4;
  const shade=Math.round(255*(-.036+.256*atlas[source]/255+.336*atlas[source+1]/255+.68*atlas[source+2]/255));
  pixels.set([shade,shade,shade,255],target);
 }
 return pixels;
}
const softwareFrames=new WeakMap();
export function waterSoftwareFrame(texture,seconds){
 const image=texture?.image;if(!image||image.width!==650||image.height!==650)return null;
 let cached=softwareFrames.get(image);
 if(!cached){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=650;
  const context=canvas.getContext('2d');context.drawImage(image,0,0);
  cached={pixels:context.getImageData(0,0,650,650).data,frames:[]};softwareFrames.set(image,cached);
 }
 const frame=waterFrameAt(seconds).first;
 if(!cached.frames[frame]){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=128;
  const context=canvas.getContext('2d'),data=context.createImageData(128,128);
  data.data.set(waterShadingPixels(cached.pixels,650,frame));context.putImageData(data,0,0);cached.frames[frame]=canvas;
 }
 return {image:cached.frames[frame],frame};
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
 task ||= bounded(new T.TextureLoader().loadAsync('/textures/2013/water-normal-atlas.png?v=1'),8000).then(texture=>{
  texture.flipY=false;texture.colorSpace=T.NoColorSpace;
  texture.minFilter=texture.magFilter=T.LinearFilter;texture.generateMipmaps=false;
  texture.needsUpdate=true;atlas.value=texture;ready.value=1;return texture;
 }).catch(error=>{task=null;throw error;});
 return task;
}
export function waterUniforms(clock=time){return {epikWaterAtlas:atlas,epikWaterReady:ready,epikWaterTime:clock};}
const normalFrames=new WeakMap();
function waterNormalFrame(texture,frame){
 const image=texture?.image;if(!image||image.width!==650||image.height!==650||typeof document==='undefined')return null;
 let frames=normalFrames.get(image);if(!frames){frames=[];normalFrames.set(image,frames);}
 if(!frames[frame]){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=128;
  const context=canvas.getContext('2d');if(!context)return null;
  context.drawImage(image,(frame%5)*130+1,Math.floor(frame/5)*130+1,128,128,0,0,128,128);
  const map=new T.CanvasTexture(canvas);map.flipY=false;map.colorSpace=T.NoColorSpace;
  map.wrapS=map.wrapT=T.RepeatWrapping;map.repeat.copy(texture.repeat);
  map.minFilter=map.magFilter=T.LinearFilter;map.generateMipmaps=false;
  frames[frame]=map;
 }
 return frames[frame];
}
export function animateWaterMaterial(material,getAtlas){
 const original=material.normalMap;getAtlas ||= ()=>original;
 // Keep the standard avatar shader: changing normal frames must never hide a
 // body because a device cannot compile a custom water shader.
 material.transparent=false;material.opacity=1;material.depthWrite=true;
 material.onBeforeRender=function(){
  const map=waterNormalFrame(getAtlas(),waterFrameAt(performance.now()/1000).first);
  if(map&&this.normalMap!==map){this.normalMap=map;this.needsUpdate=true;}
 };
 Object.defineProperty(material.onBeforeRender,'epikWaterAtlas',{get:getAtlas});
 material.customProgramCacheKey=()=> 'classic-2013-water-normal-frames-v2';
 return material;
}
