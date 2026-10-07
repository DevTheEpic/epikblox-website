import {cleanClothingImage} from './clothing-template.js';
import * as T from 'three';
import {surfaceHeightGLSL} from './surface-shader.js?v=3';
import {createStudLetterTexture} from './stud-letter.js';
import {isFaceId,faceImageUrl} from './faces.js';
import {isCreationId,creationImageUrl} from './creations.js';

let textureTask;
const layouts = new WeakMap();
const rect = (x,y,w,h) => new T.Vector4(x,y,w,h);
const TORSO_RECTS = [rect(231,74,128,128),rect(427,74,128,128),rect(165,74,64,128),rect(361,74,64,128),rect(231,8,128,64),rect(231,204,128,64)];
// Roblox classic 585 × 559 template: front, back, right, left, top, bottom.
const RIGHT_RECTS = [rect(217,355,64,128),rect(85,355,64,128),rect(151,355,64,128),rect(19,355,64,128),rect(217,289,64,64),rect(217,485,64,64)];
const LEFT_RECTS = [rect(308,355,64,128),rect(440,355,64,128),rect(506,355,64,128),rect(374,355,64,128),rect(308,289,64,64),rect(308,485,64,64)];
const clothRects = name => name === 'torso' ? TORSO_RECTS : name.startsWith('right') ? RIGHT_RECTS : LEFT_RECTS;

async function loadTextures() {
  const loader = new T.TextureLoader();
  const [image,relief,face,logo,frown] = await Promise.all([
    new T.ImageLoader().loadAsync('/img/Surfaces.png?v=5'),
    new T.ImageLoader().loadAsync('/img/Surfaces-Relief.png?v=1'),
    loader.loadAsync('/src/Face.webp'),
    loader.loadAsync('/src/Logo.png'),
    loader.loadAsync('/src/Frown.webp')
  ]);
  if (image.height !== image.width * 8 || image.width % 2) {
    throw new Error('Surfaces.png must use the 1:8 strip layout.');
  }
  frown.colorSpace = face.colorSpace = logo.colorSpace = T.SRGBColorSpace;
  face.anisotropy = logo.anisotropy = 4;
  const tiles = source=>[0,4].map(row => {
    const side = image.width / 2, canvas = document.createElement('canvas');
    canvas.width = canvas.height = side;
    canvas.getContext('2d').drawImage(source,0,row*side,side,side,0,0,side,side);
    const texture = new T.CanvasTexture(canvas);
    texture.colorSpace = T.NoColorSpace;
    texture.wrapS = texture.wrapT = T.RepeatWrapping;
    texture.magFilter = T.LinearFilter;
    texture.minFilter = T.LinearMipmapLinearFilter;
    texture.anisotropy = 4;
    return texture;
  });
  const ink=tiles(image),height=tiles(relief);
  return {stud:ink[0],inlet:ink[1],studRelief:height[0],inletRelief:height[1],face,logo,frown};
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
  return {geometry,size};
}

function decorate(material,layout) {
  const {name,size,textures}=layout;
  const original = material.onBeforeCompile, key = material.customProgramCacheKey();
  const ratio = textures.logo.image.width/textures.logo.image.height;
  const logoHeight = Math.min(size.x*.52/ratio,size.y*.25);
  const logoWidth = logoHeight*ratio;
  material.onBeforeCompile = function(shader,renderer) {
    original.call(this,shader,renderer);
    Object.assign(shader.uniforms,{
      epikLetterField:{value:createStudLetterTexture()},
      epikStud:{value:textures.stud},epikInlet:{value:textures.inlet},
      epikStudRelief:{value:textures.studRelief},epikInletRelief:{value:textures.inletRelief},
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
varying vec3 vEpikBodyPosition;
varying vec3 vEpikBodyNormal;
`+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
vEpikBodyPosition = epikBodyPosition;
vEpikBodyNormal = epikBodyNormal;`);
    shader.fragmentShader = surfaceHeightGLSL+`uniform sampler2D epikStud;
uniform sampler2D epikInlet;
uniform sampler2D epikStudRelief;
uniform sampler2D epikInletRelief;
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
vec4 epikCloth(sampler2D tex, vec3 p, vec3 n) {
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
  return texture2D(tex, vec2((r.x + 0.5 + uv.x * (r.z - 1.0)) / 585.0, 1.0 - (r.y + 0.5 + (1.0 - uv.y) * (r.w - 1.0)) / 559.0));
}
vec3 epikSurfaceRelief(vec2 uv, bool top, vec3 n, vec3 surfacePosition) {
  vec2 dx=dFdx(uv), dy=dFdy(uv);
  float height=top?epikStudHeight(uv):epikSurfaceHeight(epikInletRelief,uv);
  float hx=(top?epikStudHeight(uv+dx):epikSurfaceHeight(epikInletRelief,uv+dx))-height;
  float hy=(top?epikStudHeight(uv+dy):epikSurfaceHeight(epikInletRelief,uv+dy))-height;
  vec3 sx=dFdx(surfacePosition),sy=dFdy(surfacePosition),r1=cross(sy,n),r2=cross(n,sx);
  float det=dot(sx,r1);
  return normalize(abs(det)*n-sign(det)*(top?.55:.12)*(hx*r1+hy*r2));
}
`+shader.fragmentShader.replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
if (abs(vEpikBodyNormal.y) > .5 && abs(vEpikBodyPosition.y) > .35) {
 vec3 p=vEpikBodyPosition; vec3 n=normalize(vEpikBodyNormal); bool head=epikBodyKind==1.0;
 bool surface=!head||(n.y<0.0&&abs(p.x)<.275&&abs(p.z)<.275);
 vec2 uv=vec2(p.x+.5,p.z*-sign(n.y)+.5);
 if(head)uv=(uv-.5)/.55+.5;if(epikBodyKind==2.0)uv.x*=2.0;
 if(surface)normal=epikSurfaceRelief(uv,n.y>0.0,normal,-vViewPosition);
}
`).replace('#include <color_fragment>',`#include <color_fragment>
vec3 ep = vEpikBodyPosition;
vec3 en = normalize(vEpikBodyNormal);
if (abs(en.y) > 0.5 && abs(ep.y) > 0.35) {
  vec2 suv = vec2(ep.x + 0.5, ep.z * -sign(en.y) + 0.5);
  bool isHead = epikBodyKind == 1.0;
  bool drawSurface = !isHead || (en.y < 0.0 && abs(ep.x) < 0.275 && abs(ep.z) < 0.275);
  if (isHead) suv = (suv - 0.5) / 0.55 + 0.5;
  if (epikBodyKind == 2.0) suv.x *= 2.0;
  if (drawSurface) {
    float studShade=0.0;
#if NUM_DIR_LIGHTS > 0
    if(en.y>0.0)studShade=epikStudShadow(suv,-vViewPosition,directionalLights[0].direction);
#endif
    diffuseColor.rgb=en.y > 0.0 ? epikStudInk(diffuseColor.rgb,suv,studShade) : epikSurfaceInk(diffuseColor.rgb,epikInlet,suv);
  }
}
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
  material.customProgramCacheKey = () => key+'|epik-avatar-integrated-9';
  material.needsUpdate = true;
  return material;
}

// Material choices must retain the same integrated face/logo/surfaces.
export function withAvatarDetails(part,material) {
  const layout = layouts.get(part);
  const copy = material.clone();
  copy.onBeforeCompile = material.onBeforeCompile;
  copy.customProgramCacheKey = material.customProgramCacheKey;
  return layout ? decorate(copy,layout) : copy;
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

function customFace(id){
  if(!customFaces.has(id)){
    customFaces.set(id,new T.TextureLoader().loadAsync(faceImageUrl(id)).then(texture=>{
      texture.colorSpace=T.SRGBColorSpace;
      texture.anisotropy=4;
      return texture;
    }).catch(()=>null));
  }
  return customFaces.get(id);
}

export async function setAvatarFace(parts,face){
  const layout=layouts.get(parts.head);if(!layout)return;
  const apply=texture=>{
    layout.face=texture;
    if(layout.shader?.uniforms.epikFace)layout.shader.uniforms.epikFace.value=texture;
  };
  layout.requested=face;
  if(face==='Frown'){apply(layout.textures.frown);return;}
  apply(layout.textures.face);
  if(!isFaceId(face)||face==='Smile')return;
  const texture=await customFace(face);
  if(texture&&layout.requested===face)apply(texture);
}

const customClothing=new Map();

function clothingTexture(id){
  if(!customClothing.has(id)){
    customClothing.set(id,new T.TextureLoader().loadAsync(creationImageUrl(id)).then(async texture=>{
      texture.image=await cleanClothingImage(texture.image).catch(()=>texture.image);texture.needsUpdate=true;
      texture.colorSpace=T.SRGBColorSpace;
      texture.anisotropy=4;
      texture.generateMipmaps=false;
      texture.minFilter=T.LinearFilter;
      texture.magFilter=T.LinearFilter;
      texture.wrapS=texture.wrapT=T.ClampToEdgeWrapping;
      return texture;
    }).catch(()=>{customClothing.delete(id);return null;}));
  }
  return customClothing.get(id);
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
  const wanted={tshirt:null,shirt:null,pants:null};
  for(const info of infos)if(info&&Object.hasOwn(wanted,info.kind)&&isCreationId(info.id))wanted[info.kind]=info.id;
  const key=JSON.stringify(wanted);
  const layoutsToDress=['torso','leftarm','rightarm','leftleg','rightleg'].map(name=>layouts.get(parts[name])).filter(Boolean);
  for(const layout of layoutsToDress)layout.clothingKey=key;
  const [tee,top,bottom]=await Promise.all([wanted.tshirt,wanted.shirt,wanted.pants].map(id=>id?clothingTexture(id):null));
  for(const layout of layoutsToDress)if(layout.clothingKey===key)wearClothing(layout,tee,top,bottom);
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
