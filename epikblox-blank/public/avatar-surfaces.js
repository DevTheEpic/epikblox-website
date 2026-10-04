import * as T from 'three';
import {isFaceId,faceImageUrl} from './faces.js';
import {isCreationId,creationImageUrl} from './creations.js';

let textureTask;
const layouts = new WeakMap();

async function loadTextures() {
  const loader = new T.TextureLoader();
  const [image,face,logo,frown] = await Promise.all([
    new T.ImageLoader().loadAsync('/img/Surfaces.png'),
    loader.loadAsync('/src/Face.webp'),
    loader.loadAsync('/src/Logo.png'),
    loader.loadAsync('/src/Frown.webp')
  ]);
  if (image.height !== image.width * 8 || image.width % 2) {
    throw new Error('Surfaces.png must use the 64x512 strip layout.');
  }
  frown.colorSpace = face.colorSpace = logo.colorSpace = T.SRGBColorSpace;
  face.anisotropy = logo.anisotropy = 4;
  const tiles = [0,4].map(row => {
    const side = image.width / 2, canvas = document.createElement('canvas');
    canvas.width = canvas.height = side;
    canvas.getContext('2d').drawImage(image,0,row*side,side,side,0,0,side,side);
    const texture = new T.CanvasTexture(canvas);
    texture.colorSpace = T.NoColorSpace;
    texture.wrapS = texture.wrapT = T.RepeatWrapping;
    texture.magFilter = T.LinearFilter;
    texture.minFilter = T.LinearMipmapLinearFilter;
    texture.anisotropy = 4;
    return texture;
  });
  return {stud:tiles[0],inlet:tiles[1],face,logo,frown};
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
      epikStud:{value:textures.stud},epikInlet:{value:textures.inlet},
      epikFace:{value:layout.face||textures.face},epikLogo:{value:textures.logo},
      epikShirt:{value:layout.shirt||textures.logo},epikShirtOn:{value:layout.shirt?1:0},
      epikBodyKind:{value:name==='head'?1:name==='torso'?2:0},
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
    shader.fragmentShader = `uniform sampler2D epikStud;
uniform sampler2D epikInlet;
uniform sampler2D epikFace;
uniform sampler2D epikLogo;
uniform sampler2D epikShirt;
uniform float epikShirtOn;
uniform float epikBodyKind;
uniform vec2 epikLogoSize;
varying vec3 vEpikBodyPosition;
varying vec3 vEpikBodyNormal;
`+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
vec3 ep = vEpikBodyPosition;
vec3 en = normalize(vEpikBodyNormal);
if (abs(en.y) > 0.5 && abs(ep.y) > 0.35) {
  vec2 suv = vec2(ep.x + 0.5, ep.z * -sign(en.y) + 0.5);
  bool isHead = epikBodyKind == 1.0;
  bool drawSurface = !isHead || (en.y < 0.0 && abs(ep.x) < 0.275 && abs(ep.z) < 0.275);
  if (isHead) suv = (suv - 0.5) / 0.55 + 0.5;
  if (epikBodyKind == 2.0) suv.x *= 2.0;
  if (drawSurface) diffuseColor.rgb *= 2.0 * (en.y > 0.0 ? texture2D(epikStud,suv).rgb : texture2D(epikInlet,suv).rgb);
}
if (en.z > 0.5 && ep.z > 0.25) {
  vec2 fuv = ep.xy / vec2(0.45,0.9) + 0.5;
  vec2 luv = (ep.xy - vec2(0.42-epikLogoSize.x,0.4-epikLogoSize.y)) / epikLogoSize;
  vec4 ink = vec4(0.0);
  if (epikBodyKind == 1.0 && all(greaterThanEqual(fuv,vec2(0.0))) && all(lessThanEqual(fuv,vec2(1.0)))) ink = texture2D(epikFace,fuv);
  if (epikBodyKind == 2.0 && all(greaterThanEqual(luv,vec2(0.0))) && all(lessThanEqual(luv,vec2(1.0)))) ink = texture2D(epikLogo,luv);
  if (epikBodyKind == 2.0 && epikShirtOn > 0.5) ink = texture2D(epikShirt,ep.xy+0.5);
  diffuseColor.rgb = mix(diffuseColor.rgb,ink.rgb,ink.a);
}`);
  };
  material.customProgramCacheKey = () => key+'|epik-avatar-integrated-3';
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
      const layout = {name,size,textures};layouts.set(part,layout);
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

const customShirts=new Map();

function customShirt(id){
  if(!customShirts.has(id)){
    customShirts.set(id,new T.TextureLoader().loadAsync(creationImageUrl(id)).then(texture=>{
      texture.colorSpace=T.SRGBColorSpace;
      texture.anisotropy=4;
      return texture;
    }).catch(()=>null));
  }
  return customShirts.get(id);
}

export async function setAvatarShirt(parts,id){
  const layout=layouts.get(parts.torso);if(!layout)return;
  const apply=texture=>{
    layout.shirt=texture||null;
    const uniforms=layout.shader?.uniforms;
    if(uniforms?.epikShirt){uniforms.epikShirt.value=texture||layout.textures.logo;uniforms.epikShirtOn.value=texture?1:0;}
  };
  layout.shirtRequested=id||null;
  if(!isCreationId(id)){apply(null);return;}
  const texture=await customShirt(id);
  if(layout.shirtRequested===id)apply(texture);
}
