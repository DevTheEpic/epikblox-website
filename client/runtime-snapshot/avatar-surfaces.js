import {assetImage,bounded} from './asset-loading.js';
import {cleanClothingImage} from './clothing-template.js';
import * as T from 'three';
import {surfaceColorGLSL} from './surface-shader.js?v=7';
import {SURFACE_ATLAS_URL,createSurfaceTexture} from './surface-atlas.js?v=89';
import {isFaceId,faceImageUrl} from './faces.js';
import {isCreationId,creationImageUrl} from './creations.js';

let textureTask;
const layouts = new WeakMap();
const materialSources = new WeakMap();
const rect = (x,y,w,h) => new T.Vector4(x,y,w,h);
const TORSO_RECTS = [rect(231,74,128,128),rect(427,74,128,128),rect(165,74,64,128),rect(361,74,64,128),rect(231,8,128,64),rect(231,204,128,64)];
// Roblox classic 585 × 559 template: front, back, right, left, top, bottom.
const RIGHT_RECTS = [rect(217,355,64,128),rect(85,355,64,128),rect(151,355,64,128),rect(19,355,64,128),rect(217,289,64,64),rect(217,485,64,64)];
const LEFT_RECTS = [rect(308,355,64,128),rect(440,355,64,128),rect(506,355,64,128),rect(374,355,64,128),rect(308,289,64,64),rect(308,485,64,64)];
const clothRects = name => name === 'torso' ? TORSO_RECTS : name.startsWith('right') ? RIGHT_RECTS : LEFT_RECTS;

async function loadTextures() {
  const loader = new T.TextureLoader();
  const [image,face,logo,frown] = await bounded(Promise.all([
    new T.ImageLoader().loadAsync(SURFACE_ATLAS_URL),
    loader.loadAsync('/src/Face.webp'),
    loader.loadAsync('/src/Logo.png'),
    loader.loadAsync('/src/Frown.webp')
  ]),8000);
  frown.colorSpace = face.colorSpace = logo.colorSpace = T.SRGBColorSpace;
  face.anisotropy = logo.anisotropy = 4;
  const ink=[0,1].map(section=>createSurfaceTexture(image,section,{cell:true}));
  return {stud:ink[0],inlet:ink[1],face,logo,frown};
}

// Rest-pose coordinates belong to the body's own vertices, so skinning also
// moves its surface details. No extra mesh, depth offset, or transparency pass.
export function prepareAvatarGeometry(part) {
  part.updateWorldMatrix(true,false);
  if (part.isSkinnedMesh) part.skeleton.update();
  const geometry = part.geometry.clone();
  const positions = geometry.attributes.position, normals = geometry.attributes.normal;
  const points = new Float32Array(positions.count*3);
  const directions = new Float32Array(positions.count*3);
  const bounds = new T.Box3(), point = new T.Vector3(), normal = new T.Vector3();
  const normalMatrix = new T.Matrix3().getNormalMatrix(part.matrixWorld);
  for (let i=0;i<positions.count;i++) {
    part.getVertexPosition(i,point).applyMatrix4(part.matrixWorld);
    bounds.expandByPoint(point);point.toArray(points,i*3);
    normal.fromBufferAttribute(normals,i).applyNormalMatrix(normalMatrix).toArray(directions,i*3);
  }
  const size = bounds.getSize(new T.Vector3()), center = bounds.getCenter(new T.Vector3());
  for (let i=0;i<positions.count;i++) {
    for (let axis=0;axis<3;axis++) points[i*3+axis]=(points[i*3+axis]-center.getComponent(axis))/Math.max(size.getComponent(axis),.0001);
  }
  geometry.setAttribute('epikBodyPosition',new T.BufferAttribute(points,3));
  geometry.setAttribute('epikBodyNormal',new T.BufferAttribute(directions,3));
  if(!geometry.attributes._epikclothinguv)geometry.setAttribute('_epikclothinguv',new T.BufferAttribute(new Float32Array(points.length),3));
  return {geometry,size};
}

function decorate(material,layout) {
  const {name,size,textures}=layout;
  const original = material.onBeforeCompile, key = material.customProgramCacheKey();
  materialSources.set(material,{compile:original,key,render:material.onBeforeRender});
  const ratio = textures.logo.image.width/textures.logo.image.height;
  const logoHeight = Math.min(size.x*.52/ratio,size.y*.25);
  const logoWidth = logoHeight*ratio;
  material.onBeforeCompile = function(shader,renderer) {
    original.call(this,shader,renderer);
    const normalAnchor=shader.fragmentShader.includes('#include <normal_fragment_maps>')?'#include <normal_fragment_maps>':'// epik normal ready';
    Object.assign(shader.uniforms,{
      epikStud:{value:textures.stud},epikInlet:{value:textures.inlet},
      epikFace:{value:layout.face||textures.face},epikLogo:{value:textures.logo},
      epikShirt:{value:layout.shirt||textures.logo},epikShirtOn:{value:layout.shirt?1:0},
      epikTop:{value:layout.top||textures.logo},epikTopOn:{value:layout.top?1:0},
      epikBottom:{value:layout.bottom||textures.logo},epikBottomOn:{value:layout.bottom?1:0},
      epikRects:{value:layout.rects},
      epikBodyKind:{value:name==='head'?1:name==='torso'?2:name.endsWith('arm')?3:name.endsWith('leg')?4:0},
      epikBlank:{value:layout.blank?1:0},
      epikLogoSize:{value:new T.Vector2(logoWidth/size.x,logoHeight/size.y)}
    });
    layout.shader=shader;
    shader.vertexShader = `attribute vec3 epikBodyPosition;
attribute vec3 epikBodyNormal;
attribute vec3 _epikclothinguv;
varying vec3 vEpikBodyPosition;
varying vec3 vEpikBodyNormal;
varying vec3 vEpikClothingUV;
`+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
vEpikBodyPosition = epikBodyPosition;
vEpikBodyNormal = epikBodyNormal;
vEpikClothingUV = _epikclothinguv;`);
    shader.fragmentShader = surfaceColorGLSL+`uniform sampler2D epikStud;
uniform sampler2D epikInlet;
uniform sampler2D epikFace;
uniform sampler2D epikLogo;
uniform sampler2D epikShirt;
uniform float epikShirtOn;
uniform float epikBodyKind;
uniform float epikBlank;
uniform vec2 epikLogoSize;
uniform sampler2D epikTop;
uniform sampler2D epikBottom;
uniform float epikTopOn;
uniform float epikBottomOn;
uniform vec4 epikRects[6];
varying vec3 vEpikBodyPosition;
varying vec3 vEpikBodyNormal;
varying vec3 vEpikClothingUV;
vec3 epikFaceNormal() {
  vec3 n=cross(dFdx(vEpikBodyPosition),dFdy(vEpikBodyPosition));
  return normalize(dot(n,vEpikBodyNormal)<0.0?-n:n);
}
vec4 epikCloth(sampler2D tex, vec3 p, vec3 n) {
  if(vEpikClothingUV.z > 0.5) return texture2D(tex,vEpikClothingUV.xy);
  vec3 a = abs(n);
  int face = 0;
  vec2 uv = vec2(p.x + 0.5, p.y + 0.5);
  if (a.z >= a.x && a.z >= a.y) {
    if (n.z < 0.0) { face = 1; uv.x = 0.5 - p.x; }
  } else if (a.x >= a.y) {
    if (n.x < 0.0) { face = 2; uv.x = p.z + 0.5; }
    else { face = 3; uv.x = 0.5 - p.z; }
  } else if (n.y > 0.0) {
    face = 4; uv.y = 0.5 - p.z;
  } else {
    face = 5; uv.y = p.z + 0.5;
  }
  vec4 r = epikRects[face];
  uv = clamp(uv, 0.0, 1.0);
  // Sample pixel centers inside each face, keeping the atlas gutters out.
  return texture2D(tex, vec2((r.x + 1.5 + uv.x * (r.z - 3.0)) / 585.0, 1.0 - (r.y + 1.5 + (1.0 - uv.y) * (r.w - 3.0)) / 559.0));
}
`+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
vec3 ep = vEpikBodyPosition;
vec3 en = epikFaceNormal();
if (epikBottomOn > 0.5 && (epikBodyKind == 2.0 || epikBodyKind == 4.0)) {
  vec4 pants = epikCloth(epikBottom, ep, en);
  diffuseColor.rgb = mix(diffuseColor.rgb, pants.rgb, pants.a);
}
if (epikTopOn > 0.5 && (epikBodyKind == 2.0 || epikBodyKind == 3.0)) {
  vec4 top = epikCloth(epikTop, ep, en);
  diffuseColor.rgb = mix(diffuseColor.rgb, top.rgb, top.a);
}
if (en.z > 0.5 && ep.z > 0.25) {
  vec2 fuv = ep.xy / vec2(0.45,0.9) + 0.5;
  vec2 luv = (ep.xy - vec2(0.42-epikLogoSize.x,0.4-epikLogoSize.y)) / epikLogoSize;
  vec4 ink = vec4(0.0);
  if (epikBlank < 0.5 && epikBodyKind == 1.0 && all(greaterThanEqual(fuv,vec2(0.0))) && all(lessThanEqual(fuv,vec2(1.0)))) ink = texture2D(epikFace,fuv);
  if (epikBlank < 0.5 && epikBodyKind == 2.0 && epikTopOn < 0.5 && epikBottomOn < 0.5 && all(greaterThanEqual(luv,vec2(0.0))) && all(lessThanEqual(luv,vec2(1.0)))) ink = texture2D(epikLogo,luv);
  if (epikBodyKind == 2.0 && epikShirtOn > 0.5) ink = texture2D(epikShirt,ep.xy+0.5);
  diffuseColor.rgb = mix(diffuseColor.rgb,ink.rgb,ink.a);
}`);
  };
  material.customProgramCacheKey = () => key+'|epik-avatar-integrated-89';
  material.needsUpdate = true;
  return material;
}

// Material choices must retain the same integrated face/logo/surfaces.
export function withAvatarDetails(part,material) {
  const layout = layouts.get(part);
  const copy = material.clone();
  copy.onBeforeCompile = material.onBeforeCompile;
  copy.onBeforeRender = material.onBeforeRender;
  copy.customProgramCacheKey = material.customProgramCacheKey;
  return layout ? decorate(copy,layout) : copy;
}

// Detached body pieces keep their own appearance, including the vertex-bound
// face and clothing. Respawning or recoloring the wearer cannot change it.
export function snapshotAvatarMaterial(part) {
  const source=part.material,copy=source.clone(),base=materialSources.get(source);
  copy.onBeforeCompile=base?.compile||source.onBeforeCompile;
  copy.onBeforeRender=base?.render||source.onBeforeRender;
  copy.customProgramCacheKey=base?()=>base.key:source.customProgramCacheKey;
  const layout=layouts.get(part);
  return layout&&base?decorate(copy,{...layout,shader:null}):copy;
}

export async function createAvatarSurfaces() {
  textureTask ||= loadTextures().catch(error => {textureTask=null;throw error;});
  const textures = await textureTask;
  return function addAvatarSurfaces(model,parts,geometries=[]) {
    model.updateWorldMatrix(true,true);
    for (const name of ['head','torso','leftarm','rightarm','leftleg','rightleg']) {
      const part = parts[name];
      if (!part || layouts.has(part)) continue;
      const {geometry,size} = prepareAvatarGeometry(part);
      part.geometry = geometry;geometries.push(geometry);
      const layout = {name,size,textures,rects:clothRects(name)};layouts.set(part,layout);
      decorate(part.material,layout);
    }
  };
}

const customFaces=new Map();

function cachedTexture(cache,id,url,clothing=false){
  if(!cache.has(id)){
    const task=assetImage(url).then(async image=>{
      const texture=new T.Texture(clothing?await cleanClothingImage(image):image);
      texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=4;texture.needsUpdate=true;
      if(clothing){texture.generateMipmaps=false;texture.minFilter=T.LinearFilter;texture.magFilter=T.LinearFilter;texture.wrapS=texture.wrapT=T.ClampToEdgeWrapping;}
      return {ok:true,status:'ready',texture};
    }).catch(error=>{cache.delete(id);return {ok:false,status:error.transient===false?'missing':'unavailable',texture:null};});
    cache.set(id,task);
  }
  return cache.get(id);
}
export async function prepareAvatarFace(face='Smile'){
  textureTask ||= loadTextures().catch(error=>{textureTask=null;throw error;});
  const textures=await textureTask;
  if(face==='Smile'||face==='Frown'||!isFaceId(face))return {ok:true,status:'ready',texture:face==='Frown'?textures.frown:textures.face};
  const result=await cachedTexture(customFaces,face,faceImageUrl(face));
  return {...result,texture:result.texture||textures.face};
}
export function applyAvatarFace(parts,result){
  const layout=layouts.get(parts.head);if(!layout)return;
  layout.face=result.texture;
  if(layout.shader?.uniforms.epikFace)layout.shader.uniforms.epikFace.value=result.texture;
}
export async function setAvatarFace(parts,face){
  const layout=layouts.get(parts.head);if(!layout)return {ok:false,status:'uninitialized'};
  const generation=(layout.faceGeneration||0)+1;layout.faceGeneration=generation;
  const result=await prepareAvatarFace(face);
  if(layout.faceGeneration===generation)applyAvatarFace(parts,result);
  return result;
}
const customClothing=new Map();
export async function prepareAvatarClothing(infos=[]){
  const wanted={tshirt:null,shirt:null,pants:null};
  for(const info of infos)if(info&&Object.hasOwn(wanted,info.kind)&&isCreationId(info.id))wanted[info.kind]=info.id;
  const entries=await Promise.all(Object.entries(wanted).map(async([kind,id])=>[kind,id?await cachedTexture(customClothing,id,creationImageUrl(id),true):{ok:true,status:'empty',texture:null}]));
  return {ok:entries.every(([,r])=>r.ok),status:entries.every(([,r])=>r.ok)?'ready':'fallback',textures:Object.fromEntries(entries.map(([kind,r])=>[kind,r.texture])),resources:Object.fromEntries(entries)};
}
function wearClothing(layout,tee,top,bottom){
  layout.shirt=tee||null;
  layout.top=top||null;
  layout.bottom=bottom||null;
  const uniforms=layout.shader?.uniforms;
  if(!uniforms?.epikShirt)return;
  uniforms.epikShirt.value=tee||layout.textures.logo;
  uniforms.epikShirtOn.value=tee?1:0;
  uniforms.epikTop.value=top||layout.textures.logo;
  uniforms.epikTopOn.value=top?1:0;
  uniforms.epikBottom.value=bottom||layout.textures.logo;
  uniforms.epikBottomOn.value=bottom?1:0;
}

export async function setAvatarClothing(parts,infos=[]){
  const targets=Object.values(parts).map(p=>layouts.get(p)).filter(Boolean),ticket={};
  for(const layout of targets)layout.clothingTicket=ticket;
  const result=await prepareAvatarClothing(infos);
  for(const layout of targets)if(layout.clothingTicket===ticket)wearClothing(layout,result.textures.tshirt,result.textures.shirt,result.textures.pants);
  return result;
}

export function setAvatarBlank(parts,blank){
  for(const part of Object.values(parts)){
    const layout=layouts.get(part);if(!layout)continue;
    layout.blank=!!blank;
    if(layout.shader?.uniforms.epikBlank)layout.shader.uniforms.epikBlank.value=blank?1:0;
  }
}
export function setAvatarClothingTextures(parts,{tshirt=null,shirt=null,pants=null}={}){
  for(const name of ['torso','leftarm','rightarm','leftleg','rightleg']){
    const layout=layouts.get(parts[name]);if(layout)wearClothing(layout,tshirt,shirt,pants);
  }
}

export const avatarSurfaceLayout=part=>layouts.get(part);

// Package geometry already stores normalized rest-pose coordinates. Reuse the
// appearance layout while replacing its dimensions; never sample an animated pose.
export function refreshAvatarPackageSurfaces(parts){
 for(const part of Object.values(parts)){const layout=layouts.get(part);if(!layout)continue;part.geometry.computeBoundingBox();layout.size=part.geometry.boundingBox.getSize(new T.Vector3()).multiply(part.getWorldScale(new T.Vector3()));const source=materialSources.get(part.material);if(source){part.material.onBeforeCompile=source.compile;part.material.onBeforeRender=source.render;part.material.customProgramCacheKey=()=>source.key;}decorate(part.material,layout);}
}
