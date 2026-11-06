import {applyAvatarPackage} from '../epikblox-blank/public/avatar-package.js';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {CATALOG_ITEMS} from '../epikblox-blank/public/catalog-items.js';
import {creationIdsOf,isCreationId} from '../epikblox-blank/public/creations.js';
import {BUILT_IN_FACES,cleanFace} from '../epikblox-blank/public/faces.js';
import {accessoryAnchors,fitCreationAccessory,prepareAccessoryModel} from '../epikblox-blank/public/accessory-anchors.js';
import {fitBuiltinAccessory} from '../epikblox-blank/public/accessories.js';
import {prepareAvatarGeometry} from '../epikblox-blank/public/avatar-surfaces.js';
import {cleanClothingPNG,decodePNG,encodePNG} from './clothing-png.js';
import {r15ClothingTemplate} from './r15-clothing86.js';
import {avatarPanel,avatarPanelPixels} from './avatar-panel.js';
import {decodeAvatarPixels,overlayFace,rasterAvatar} from './avatar-pixels.js';
import {materialFor,materialChoices} from '../epikblox-blank/public/avatar-materials.js';
import {triangleOutline,bodyTriangleFace} from '../epikblox-blank/public/preview-triangle.js';
const defaults={head:'#f5cd30',torso:'#0d69ac',leftarm:'#f5cd30',rightarm:'#f5cd30',leftleg:'#4b974b',rightleg:'#4b974b'};
const torso=[[231,74,128,128],[427,74,128,128],[165,74,64,128],[361,74,64,128],[231,8,128,64],[231,204,128,64]];
const right=[[217,355,64,128],[85,355,64,128],[151,355,64,128],[19,355,64,128],[217,289,64,64],[217,485,64,64]];
const left=[[308,355,64,128],[440,355,64,128],[506,355,64,128],[374,355,64,128],[308,289,64,64],[308,485,64,64]];
const decode=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
const base64=bytes=>{let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s);};
const dataURI=(bytes,type)=>`data:${type};base64,${base64(bytes)}`;
const xml=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const assets=new Map();
async function asset(env,path){
 if(!assets.has(path))assets.set(path,env.ASSETS.fetch(new Request('https://assets.local'+path)).then(async r=>{if(!r.ok)throw Error('Avatar asset unavailable');return new Uint8Array(await r.arrayBuffer());}).catch(e=>{assets.delete(path);throw e;}));return assets.get(path);
}
// Load the real GLB and skeleton without asking the server for a browser canvas.
// Embedded textures remain data URIs in the resulting SVG.
export async function loadAvatarGLB(bytes){
 const loader=new GLTFLoader();loader.register(parser=>({name:'EPIK_SERVER_TEXTURES',async loadTexture(index){
  const definition=parser.json.textures[index],image=parser.json.images[definition.source];let uri=image.uri;
  if(!uri){const buffer=await parser.getDependency('bufferView',image.bufferView);uri=dataURI(new Uint8Array(buffer),image.mimeType);}
  if(!/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(uri||''))throw Error('Accessory texture unavailable');
  const sampler=parser.json.samplers?.[definition.sampler]||{},wrapping={33071:T.ClampToEdgeWrapping,33648:T.MirroredRepeatWrapping,10497:T.RepeatWrapping},filters={9728:T.NearestFilter,9729:T.LinearFilter,9984:T.NearestMipmapNearestFilter,9985:T.LinearMipmapNearestFilter,9986:T.NearestMipmapLinearFilter,9987:T.LinearMipmapLinearFilter};
  const texture=new T.Texture();texture.flipY=false;texture.wrapS=wrapping[sampler.wrapS]??T.RepeatWrapping;texture.wrapT=wrapping[sampler.wrapT]??T.RepeatWrapping;texture.magFilter=filters[sampler.magFilter]??T.LinearFilter;texture.minFilter=filters[sampler.minFilter]??T.LinearMipmapLinearFilter;texture.userData.svgURI=uri;return texture;
 }}));
 return loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
}
const avatarFiles=new Map();
const builtinModels=new Map();
async function baseAvatar(env,bodyType){const path=bodyType==='R15'?'/assets/avatar/r15/Avatar-R15.glb':'/src/Avatar-2008.glb';if(!avatarFiles.has(path))avatarFiles.set(path,asset(env,path).then(loadAvatarGLB).catch(e=>{avatarFiles.delete(path);throw e;}));return avatarFiles.get(path);}
async function builtinModel(env,item){if(!builtinModels.has(item.id))builtinModels.set(item.id,asset(env,item.model).then(loadAvatarGLB).catch(e=>{builtinModels.delete(item.id);throw e;}));return builtinModels.get(item.id);}
const surfaceFace=n=>{const a=[Math.abs(n.x),Math.abs(n.y),Math.abs(n.z)];return a[2]>=a[0]&&a[2]>=a[1]?(n.z<0?1:0):a[0]>=a[1]?(n.x<0?2:3):(n.y>0?4:5);};
const bodyUV=(p,f)=>[f===1?.5-p.x:f===2?p.z+.5:f===3?.5-p.z:p.x+.5,f===4?p.z+.5:f===5?.5-p.z:.5-p.y];
const n=value=>Number(value.toFixed(6));
export const textureClip=(points,padding=.6)=>triangleOutline(points,padding);
export async function renderAvatarSVG(profile,items,env,{catalog=false,headshot=false,raster=false}={}){
 const model=clone((await baseAvatar(env,profile.bodyType)).scene),parts={},scene=new T.Scene(),textures=new Map(),defs=[];
 defs.push('<clipPath id="avatar-unit-panel"><rect width="1" height="1"/></clipPath>');
 const texture=(markup,clamp=false)=>{const key=(clamp?'clamp:':'')+markup;if(!textures.has(key)){
  const id='t'+textures.size;textures.set(key,id);
  // A one-unit nested SVG creates a viewport that some image renderers rasterize
  // before the triangle transform. Groups keep the original bitmap resolution.
  if(!clamp)defs.push(`<g id="${id}">${markup}</g>`);
  else {
   // Extend each opaque body panel with its own edge pixels. Enlarging a
   // triangle's clip alone cannot cover seams if the texture ends at UV 0/1.
   const panel=id+'-panel',pieces=[`<use href="#${panel}"/>`],edge=16/256,sample=1/256;
   for(const x of [-1,0,1])for(const y of [-1,0,1]){if(!x&&!y)continue;
    const left=x<0?-edge:x>0?1:0,top=y<0?-edge:y>0?1:0,w=x?edge:1,h=y?edge:1;
    const clip=id+'-edge-'+(x+1)+(y+1),sx=x>0?1-sample:0,sy=y>0?1-sample:0,a=w/(x?sample:1),d=h/(y?sample:1);
    defs.push(`<clipPath id="${clip}"><rect x="${left}" y="${top}" width="${w}" height="${h}"/></clipPath>`);
    pieces.push(`<g clip-path="url(#${clip})"><use href="#${panel}" transform="matrix(${a} 0 0 ${d} ${left-a*sx} ${top-d*sy})"/></g>`);
   }
   defs.push(`<g id="${panel}" clip-path="url(#avatar-unit-panel)">${markup}</g><g id="${id}">${pieces.join('')}</g>`);
  }
 }return textures.get(key);};
 const selection=catalog?'normal':materialFor(profile.username,profile.material),material=materialChoices.find(m=>m.id===selection);let materialImage;
 if(selection!=='normal'){
  materialImage=dataURI(await asset(env,selection==='sand'?'/assets/terrain/sandTop.png':'/textures/2013/'+selection+'-diffuse.png'),'image/png');
  defs.push(`<image id="classic-material" href="${materialImage}" width="1" height="1" preserveAspectRatio="none"/>`);
 }
 model.traverse(part=>{if(part.isLight)part.visible=false;if(!part.isMesh)return;const name=part.name.toLowerCase().replace(/[^a-z]/g,'');if(!(name in defaults))return;parts[name]=part;part.userData.body=name;part.material=new T.MeshBasicMaterial({color:catalog?'#a3a3a3':/^#[0-9a-f]{6}$/i.test(profile.bodyColors?.[name])?profile.bodyColors[name]:defaults[name]});});
 const bodyPackage=items.find(item=>item.kind==='package');if(bodyPackage){const gltf=await loadAvatarGLB(decode(bodyPackage.data));applyAvatarPackage(parts,gltf.scene,{preview:!!catalog});}
 if(materialImage)for(const [name,part] of Object.entries(parts)){
  const tint=part.material.color.getHexString(),rgb=[0,2,4].map(i=>parseInt(tint.slice(i,i+2),16)/255);
  defs.push(`<filter id="classic-tint-${name}" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values="0"/><feComponentTransfer>${['R','G','B'].map((c,i)=>`<feFunc${c} type="linear" slope="${rgb[i]}"/>`).join('')}</feComponentTransfer></filter>`);
 }
 const box=new T.Box3().setFromObject(model),height=box.getSize(new T.Vector3()).y;model.scale.multiplyScalar(6/height);model.position.sub(box.setFromObject(model).getCenter(new T.Vector3()));scene.add(model);scene.updateMatrixWorld(true);accessoryAnchors(model,parts);
 for(const part of Object.values(parts))part.geometry=prepareAvatarGeometry(part).geometry;
 const equipped=new Set(profile.equippedItems||[]),warnings=[];
 for(const item of CATALOG_ITEMS.filter(item=>equipped.has(item.id))){try{fitBuiltinAccessory(model,parts,(await builtinModel(env,item)).scene,item);}catch{warnings.push(item.name);}}
 for(const item of items.filter(item=>item.kind==='accessory')){try{const file=await loadAvatarGLB(decode(item.data));if(!fitCreationAccessory(model,parts,prepareAccessoryModel(file.scene),{...item,id:item._id}))throw Error('Accessory geometry unavailable');}catch{warnings.push(item.name);}}
 if(catalog&&warnings.length)throw Error('Catalog accessory could not fully load');
 const clothes={},clothingPixels={};for(const item of items.filter(item=>['shirt','pants','tshirt'].includes(item.kind))){
  const bytes=await cleanClothingPNG(decode(item.data),env),uri=dataURI(bytes,'image/png'),id='clothing-'+item.kind;
  try{clothingPixels[item.kind]=await decodePNG(bytes);}catch{}
  clothes[item.kind]='#'+id;if(materialImage||!clothingPixels[item.kind])defs.push(`<image id="${id}" href="${uri}" width="${item.kind==='tshirt'?1:585}" height="${item.kind==='tshirt'?1:559}" preserveAspectRatio="none"/>`);
 }
 let face;if(!catalog){const id=cleanFace(profile.face);const custom=items.find(item=>item.kind==='face');if(custom)face=`data:${custom.type};base64,${custom.data}`;else face=dataURI(await asset(env,id==='Frown'?'/src/Frown.webp':'/src/Face.webp'),'image/webp');}
 const panels=new Map();let materialPixels;
 if(materialImage)try{materialPixels=await decodePNG(decode(materialImage.split(',')[1]));}catch{}
 if(!materialImage||materialPixels)for(const [name,part] of Object.entries(parts))for(let f=0;f<6;f++){
  const rect=(name==='torso'?torso:name.startsWith('right')?right:left)[f],layers=[];
  if(clothingPixels.pants&&(name==='torso'||name.endsWith('leg')))layers.push({image:clothingPixels.pants,rect});
  if(clothingPixels.shirt&&(name==='torso'||name.endsWith('arm')))layers.push({image:clothingPixels.shirt,rect});
  if(clothingPixels.tshirt&&name==='torso'&&f===0){const image=clothingPixels.tshirt;layers.push({image,rect:[0,0,image.width,image.height]});}
  if(!raster&&layers.length)panels.set(name+f,dataURI(await avatarPanel(part.material.color.getHexString(),layers,128,materialPixels?{image:materialPixels,repeatX:(f<2||f>3?name==='torso'?2:name==='head'?2:1:1)*material.repeat,repeatY:(f<4?2:1)*material.repeat}:null),'image/png'));
 }
 const materialPatterns=new Set();
 function bodyTexture(part,f){
  const name=part.userData.body,color='#'+part.material.color.getHexString(),rect=(name==='torso'?torso:name.startsWith('right')?right:left)[f];
  const panel=panels.get(name+f);
  if(panel)return texture(`<image href="${panel}" width="1" height="1" preserveAspectRatio="none"/>`,true);
  let markup=`<rect width="1" height="1" fill="${color}"/>`;
  if(materialImage){
   const width=(f<2||f>3?name==='torso'?2:name==='head'?2:1:1)*material.repeat,height=(f<4?2:1)*material.repeat,id=`classic-pattern-${name}-${width}-${height}`;
   if(!materialPatterns.has(id)){materialPatterns.add(id);defs.push(`<pattern id="${id}" patternUnits="userSpaceOnUse" width="${1/width}" height="${1/height}"><use href="#classic-material" transform="scale(${1/width} ${1/height})" filter="url(#classic-tint-${name})"/></pattern>`);}
   markup+=`<rect width="1" height="1" fill="url(#${id})"/>`;
  }
  const layer=uri=>{if(uri){const x=rect[0]+1.5,y=rect[1]+1.5,w=rect[2]-3,h=rect[3]-3;markup+=`<g clip-path="url(#avatar-unit-panel)"><use href="${uri}" transform="matrix(${1/w} 0 0 ${1/h} ${-x/w} ${-y/h})"/></g>`;}};
  if(name==='torso'||name.endsWith('leg'))layer(clothes.pants);if(name==='torso'||name.endsWith('arm'))layer(clothes.shirt);
  if(f===0&&name==='torso'&&clothes.tshirt)markup+=`<use href="${clothes.tshirt}"/>`;
  if(f===0&&name==='head'&&face)markup+=`<image href="${face}" x=".275" y=".05" width=".45" height=".9" preserveAspectRatio="none"/>`;
  return texture(markup,true);
 }
 const pixelPanels=new Map(),pixelTextures=new Map();
 if(raster){
  const facePixels=face?await decodeAvatarPixels(decode(face.split(',')[1])):null;
  for(const [name,part] of Object.entries(parts))for(let f=0;f<6;f++){
   const rect=(name==='torso'?torso:name.startsWith('right')?right:left)[f],layers=[];
   if(clothingPixels.pants&&(name==='torso'||name.endsWith('leg')))layers.push({image:clothingPixels.pants,rect});
   if(clothingPixels.shirt&&(name==='torso'||name.endsWith('arm')))layers.push({image:clothingPixels.shirt,rect});
   if(clothingPixels.tshirt&&name==='torso'&&f===0){const image=clothingPixels.tshirt;layers.push({image,rect:[0,0,image.width,image.height]});}
   const panel=avatarPanelPixels(part.material.color.getHexString(),layers,name==='head'?256:128,materialPixels?{image:materialPixels,repeatX:(f<2||f>3?name==='torso'||name==='head'?2:1:1)*material.repeat,repeatY:(f<4?2:1)*material.repeat}:null);
   pixelPanels.set(name+f,name==='head'&&f===0&&facePixels?overlayFace(panel,facePixels):panel);
  }
  const uris=new Set();scene.traverseVisible(mesh=>{for(const material of Array.isArray(mesh.material)?mesh.material:[mesh.material])if(material?.map?.userData.svgURI)uris.add(material.map.userData.svgURI);});
  let texturePixels=0;
  for(const uri of uris){const image=await decodeAvatarPixels(decode(uri.split(',')[1]));texturePixels+=image.width*image.height;if(texturePixels>4*1024*1024)throw Error('Avatar texture budget exceeded');pixelTextures.set(uri,image);}
 }
 const r15Templates=new Map();
 if(profile.bodyType==='R15')for(const [name,part]of Object.entries(parts))if(name!=='head'){
  const checkerURI=part.material.map?.userData.svgURI;const checkerPixels=checkerURI?await decodeAvatarPixels(decode(checkerURI.split(',')[1])):null;
  const image=r15ClothingTemplate(part.material.color.getHexString(),name,clothingPixels,checkerPixels||materialPixels);
  r15Templates.set(name,raster?{image}:{tex:texture(`<image href="${dataURI(await encodePNG(image),'image/png')}" width="1" height="1" preserveAspectRatio="none"/>`,true)});
 }
 const camera=new T.OrthographicCamera(-2.52,2.52,3.6,-3.6,.1,100);camera.position.set(-6,3.2,15);camera.lookAt(0,0,0);camera.updateMatrixWorld(true);
 // Framing is based only on the unaccessorized head. Hats never resize faces;
 // the torso, arms and their equipped clothing remain visible below the head.
 const focus=headshot?new T.Box3().setFromObject(parts.head):new T.Box3().setFromObject(model);
 const center=focus.getCenter(new T.Vector3());
 if(headshot)center.y-=.45;
 camera.position.copy(center).add(new T.Vector3(-6,3.2,15));camera.lookAt(center);camera.updateMatrixWorld(true);
 const square=!!catalog||headshot,aspect=square?1:280/400;
 let half=0;
 for(const x of [focus.min.x,focus.max.x])for(const y of [focus.min.y,focus.max.y])for(const z of [focus.min.z,focus.max.z]){
  const p=new T.Vector3(x,y,z).applyMatrix4(camera.matrixWorldInverse);half=Math.max(half,Math.abs(p.x)/aspect,Math.abs(p.y));
 }
 half=headshot?1.7:Math.max(.1,half)*1.08;camera.top=half;camera.bottom=-half;camera.left=-half*aspect;camera.right=half*aspect;
 camera.updateProjectionMatrix();scene.updateMatrixWorld(true);
 const width=280,heightPx=catalog||headshot?280:400,triangles=[];
 scene.traverseVisible(mesh=>{
  if(!mesh.isMesh)return;if(mesh.isSkinnedMesh)mesh.skeleton.update();const geometry=mesh.geometry,index=geometry.index,count=index?.count||geometry.attributes.position.count,cache=new Map();
  const vertex=i=>{if(!cache.has(i)){const p=mesh.getVertexPosition(i,new T.Vector3()).applyMatrix4(mesh.matrixWorld).project(camera);cache.set(i,{x:(p.x+1)*width/2,y:(1-p.y)*heightPx/2,z:p.z});}return cache.get(i);};
  for(let k=0;k<count;k+=3){
   const ids=[0,1,2].map(j=>index?index.getX(k+j):k+j),p=ids.map(vertex),material=Array.isArray(mesh.material)?mesh.material[geometry.groups.find(g=>k>=g.start&&k<g.start+g.count)?.materialIndex||0]:mesh.material;
   if(!material||material.opacity===0||p.some(v=>!Number.isFinite(v.x)||v.z< -1||v.z>1))continue;
   const cross=(p[1].x-p[0].x)*(p[2].y-p[0].y)-(p[1].y-p[0].y)*(p[2].x-p[0].x);if(Math.abs(cross)<.001||material.side!==T.DoubleSide&&(cross*(mesh.matrixWorld.determinant()<0?-1:1)>=0)!==(material.side===T.BackSide))continue;
   let tex,uv,image,wrapS=1001,wrapT=1001,tint=[1,1,1];const normal=geometry.attributes.epikBodyNormal,body=geometry.attributes.epikBodyPosition;
   const native=geometry.attributes._epikclothinguv,template=r15Templates.get(mesh.userData.body);
   if(template&&native&&native.getZ(ids[0])>.5){image=template.image;tex=template.tex;uv=ids.map(i=>[native.getX(i),1-native.getY(i)]);}
   else if(mesh.userData.body&&normal&&body&&!(catalog&&bodyPackage&&material.map?.userData.svgURI)){const f=bodyTriangleFace(body,ids);if(raster)image=pixelPanels.get(mesh.userData.body+f);else tex=bodyTexture(mesh,f);uv=ids.map(i=>bodyUV(new T.Vector3().fromBufferAttribute(body,i),f));}
   else if(material.map?.userData.svgURI&&geometry.attributes[material.map.channel?'uv'+material.map.channel:'uv']){
    material.map.updateMatrix();
    if(raster){image=pixelTextures.get(material.map.userData.svgURI);wrapS=material.map.wrapS;wrapT=material.map.wrapT;tint=material.color.toArray().map(v=>T.ColorManagement.workingToColorSpace(new T.Color(v,v,v),T.SRGBColorSpace).r);}
    else tex=texture(`<image href="${material.map.userData.svgURI}" width="1" height="1" preserveAspectRatio="none"${material.map.magFilter===T.NearestFilter?' style="image-rendering:pixelated"':''}/>`);
    uv=ids.map(i=>{const v=new T.Vector2().fromBufferAttribute(geometry.attributes[material.map.channel?'uv'+material.map.channel:'uv'],i);if(raster){v.applyMatrix3(material.map.matrix);if(material.map.flipY)v.y=1-v.y;}else material.map.transformUv(v);return [v.x,v.y];});
   }
   // Body textures already contain their skin background under clothing.
   // Painting a second polygon between textured faces exposes skin along seams.
   triangles.push({image,wrapS,wrapT,tint,alphaTest:material.alphaTest,mesh:mesh.uuid,p,z:p.reduce((s,v)=>s+v.z,0)/3,tex,uv,color:'#'+(material.color?.getHexString()||'aaaaaa'),opacity:material.opacity??1});
  }
 });
 if(raster){
  const png=await rasterAvatar(triangles,width,heightPx);
  for(const part of Object.values(parts))part.geometry.dispose();
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${heightPx}" viewBox="0 0 ${width} ${heightPx}" role="img"><title>${xml(profile.username||'Catalog avatar')}</title><image width="${width}" height="${heightPx}" href="${dataURI(png,'image/png')}"/></svg>`;
 }
 // Paint a coplanar texture once, with one combined clip. Independently clipping
 // skin and clothing for each triangle leaves colored antialiasing diagonals.
 const groups=[],byTransform=new Map();
 for(const triangle of triangles){
  const {p,tex,uv,mesh,opacity}=triangle;
  if(!tex){groups.push({...triangle,points:[p]});continue;}
  const [a,b,c]=uv,[v,w,u]=p,det=(b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1]);if(Math.abs(det)<1e-10)continue;
  const xx=w.x-v.x,xy=w.y-v.y,yx=u.x-v.x,yy=u.y-v.y,A=(xx*(c[1]-a[1])-yx*(b[1]-a[1]))/det,B=(xy*(c[1]-a[1])-yy*(b[1]-a[1]))/det,C=(yx*(b[0]-a[0])-xx*(c[0]-a[0]))/det,D=(yy*(b[0]-a[0])-xy*(c[0]-a[0]))/det;
  const transform=[A,B,C,D,v.x-A*a[0]-C*a[1],v.y-B*a[0]-D*a[1]],key=[mesh,tex,opacity,...transform.map(x=>x.toFixed(3))].join('|');
  let group=byTransform.get(key);
  if(!group){group={...triangle,transform,points:[]};byTransform.set(key,group);groups.push(group);}
  group.points.push(p);group.z=group.points.reduce((sum,t)=>sum+t.reduce((s,q)=>s+q.z,0)/3,0)/group.points.length;
 }
 groups.sort((a,b)=>b.z-a.z);const shapes=[];
 for(const [i,{points,tex,transform,color,opacity}] of groups.entries()){
  let markup;
  if(tex){
   const path=points.map(p=>'M'+textureClip(p).map(v=>`${n(v.x)},${n(v.y)}`).join('L')+'Z').join(' ');
   defs.push(`<clipPath id="c${i}"><path d="${path}" fill-rule="nonzero"/></clipPath>`);
   markup=`<g clip-path="url(#c${i})"><use href="#${tex}" transform="matrix(${transform.map(n).join(' ')})"/></g>`;
  }else markup=`<polygon points="${(opacity===1?textureClip(points[0]):points[0]).map(v=>`${n(v.x)},${n(v.y)}`).join(' ')}" fill="${color}"/>`;
  shapes.push(opacity===1?markup:`<g opacity="${n(opacity)}">${markup}</g>`);
 }
 for(const part of Object.values(parts))part.geometry.dispose();
 return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${heightPx}" viewBox="0 0 ${width} ${heightPx}" shape-rendering="geometricPrecision" role="img"><title>${xml(profile.username||'Catalog avatar')}</title>${warnings.length?`<desc>Some accessories could not load: ${xml(warnings.join(', '))}</desc>`:''}<defs>${defs.join('')}</defs>${shapes.join('')}</svg>`;
}
