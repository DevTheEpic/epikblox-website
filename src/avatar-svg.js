import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {CATALOG_ITEMS} from '../epikblox-blank/public/catalog-items.js';
import {creationIdsOf,isCreationId} from '../epikblox-blank/public/creations.js';
import {BUILT_IN_FACES,cleanFace} from '../epikblox-blank/public/faces.js';
import {accessoryAnchors,fitCreationAccessory,prepareAccessoryModel} from '../epikblox-blank/public/accessory-anchors.js';
import {fitBuiltinAccessory} from '../epikblox-blank/public/accessories.js';
import {prepareAvatarGeometry} from '../epikblox-blank/public/avatar-surfaces.js';
import {cleanClothingPNG} from './clothing-png.js';
import {materialFor,materialChoices} from '../epikblox-blank/public/avatar-materials.js';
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
let avatarFile;
const builtinModels=new Map();
async function baseAvatar(env){return avatarFile ||= asset(env,'/src/Avatar-2008.glb').then(loadAvatarGLB).catch(e=>{avatarFile=null;throw e;});}
async function builtinModel(env,item){if(!builtinModels.has(item.id))builtinModels.set(item.id,asset(env,item.model).then(loadAvatarGLB).catch(e=>{builtinModels.delete(item.id);throw e;}));return builtinModels.get(item.id);}
const surfaceFace=n=>{const a=[Math.abs(n.x),Math.abs(n.y),Math.abs(n.z)];return a[2]>=a[0]&&a[2]>=a[1]?(n.z<0?1:0):a[0]>=a[1]?(n.x<0?2:3):(n.y>0?4:5);};
const bodyUV=(p,f)=>[f===1?.5-p.x:f===2?p.z+.5:f===3?.5-p.z:p.x+.5,f===4?p.z+.5:f===5?.5-p.z:.5-p.y];
const n=value=>Number(value.toFixed(6));
export function textureClip(points,padding=.4){
 const turn=(points[1].x-points[0].x)*(points[2].y-points[0].y)-(points[1].y-points[0].y)*(points[2].x-points[0].x),sign=Math.sign(turn);
 if(Math.abs(turn)<1e-6)return points;
 return points.map((p,i)=>{
  const before=points[(i+2)%3],after=points[(i+1)%3],a=new T.Vector2(p.x-before.x,p.y-before.y).normalize(),b=new T.Vector2(after.x-p.x,after.y-p.y).normalize(),normal=new T.Vector2(a.y,-a.x).multiplyScalar(sign),sum=normal.clone().add(new T.Vector2(b.y,-b.x).multiplyScalar(sign)),denominator=sum.dot(normal);
  const offset=denominator>1e-6?sum.multiplyScalar(padding/denominator):normal.multiplyScalar(padding);offset.clampLength(0,padding*2);
  return {...p,x:p.x+offset.x,y:p.y+offset.y};
 });
}
export async function renderAvatarSVG(profile,items,env,{catalog=false}={}){
 const model=clone((await baseAvatar(env)).scene),parts={},scene=new T.Scene(),textures=new Map(),defs=[];
 const texture=(markup,clamp=false)=>{const key=(clamp?'clamp:':'')+markup;if(!textures.has(key)){
  const id='t'+textures.size;textures.set(key,id);
  if(!clamp)defs.push(`<svg id="${id}" width="1" height="1" viewBox="0 0 1 1" overflow="hidden">${markup}</svg>`);
  else {
   // Extend each opaque body panel with its own edge pixels. Enlarging a
   // triangle's clip alone cannot cover seams if the texture ends at UV 0/1.
   const panel=id+'-panel',pieces=[`<use href="#${panel}"/>`],edge=.01,sample=1/256;
   for(const x of [-1,0,1])for(const y of [-1,0,1]){if(!x&&!y)continue;
    const left=x<0?-edge:x>0?1:0,top=y<0?-edge:y>0?1:0,w=x?edge:1,h=y?edge:1;
    pieces.push(`<svg x="${left}" y="${top}" width="${w}" height="${h}" viewBox="${x>0?1-sample:0} ${y>0?1-sample:0} ${x?sample:1} ${y?sample:1}" preserveAspectRatio="none" overflow="hidden"><use href="#${panel}"/></svg>`);
   }
   defs.push(`<svg id="${panel}" width="1" height="1" viewBox="0 0 1 1" overflow="hidden">${markup}</svg><svg id="${id}" width="1" height="1" viewBox="0 0 1 1" overflow="visible">${pieces.join('')}</svg>`);
  }
 }return textures.get(key);};
 const selection=catalog?'normal':materialFor(profile.username,profile.material),material=materialChoices.find(m=>m.id===selection);let materialImage;
 if(selection!=='normal'){
  materialImage=dataURI(await asset(env,selection==='sand'?'/assets/terrain/sandTop.png':'/textures/2013/'+selection+'-diffuse.png'),'image/png');
  defs.push(`<image id="classic-material" href="${materialImage}" width="1" height="1" preserveAspectRatio="none"/>`);
 }
 model.traverse(part=>{if(part.isLight)part.visible=false;if(!part.isMesh)return;const name=part.name.toLowerCase().replace(/[^a-z]/g,'');if(!(name in defaults))return;parts[name]=part;part.userData.body=name;part.material=new T.MeshBasicMaterial({color:catalog?'#a3a3a3':/^#[0-9a-f]{6}$/i.test(profile.bodyColors?.[name])?profile.bodyColors[name]:defaults[name]});});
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
 const clothes={};for(const item of items.filter(item=>['shirt','pants','tshirt'].includes(item.kind))){
  const uri=dataURI(await cleanClothingPNG(decode(item.data),env),'image/png'),id='clothing-'+item.kind;
  clothes[item.kind]='#'+id;defs.push(`<image id="${id}" href="${uri}" width="${item.kind==='tshirt'?1:585}" height="${item.kind==='tshirt'?1:559}" preserveAspectRatio="none"/>`);
 }
 let face;if(!catalog){const id=cleanFace(profile.face);const custom=items.find(item=>item.kind==='face');if(custom)face=`data:${custom.type};base64,${custom.data}`;else face=dataURI(await asset(env,id==='Frown'?'/src/Frown.webp':'/src/Face.webp'),'image/webp');}
 function bodyTexture(part,f){
  const name=part.userData.body,color='#'+part.material.color.getHexString(),rect=(name==='torso'?torso:name.startsWith('right')?right:left)[f];
  let markup=`<rect width="1" height="1" fill="${color}"/>`;
  if(materialImage){const width=(f<2||f>3?name==='torso'?2:name==='head'?2:1:1)*material.repeat,height=(f<4?2:1)*material.repeat;markup+=`<svg width="1" height="1" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none"><use href="#classic-material" filter="url(#classic-tint-${name})"/></svg>`;}
  const layer=uri=>{if(uri)markup+=`<svg width="1" height="1" viewBox="${[rect[0]+.5,rect[1]+.5,rect[2]-1,rect[3]-1].join(' ')}" preserveAspectRatio="none"><use href="${uri}"/></svg>`;};
  if(name==='torso'||name.endsWith('leg'))layer(clothes.pants);if(name==='torso'||name.endsWith('arm'))layer(clothes.shirt);
  if(f===0&&name==='torso'&&clothes.tshirt)markup+=`<use href="${clothes.tshirt}"/>`;
  if(f===0&&name==='head'&&face)markup+=`<image href="${face}" x=".275" y=".05" width=".45" height=".9" preserveAspectRatio="none"/>`;
  return texture(markup,true);
 }
 const camera=new T.OrthographicCamera(-2.52,2.52,3.6,-3.6,.1,100);camera.position.set(-6,3.2,15);camera.lookAt(0,0,0);camera.updateMatrixWorld(true);
 if(catalog){const focus=new T.Box3();for(const name of catalog==='pants'?['torso','leftleg','rightleg']:['shirt','tshirt'].includes(catalog)?['torso','leftarm','rightarm']:['head'])focus.union(new T.Box3().setFromObject(parts[name]));if(catalog==='accessory')model.traverse(part=>{if(part.userData.accessoryId||part.userData.creationId)focus.union(new T.Box3().setFromObject(part));});const center=focus.getCenter(new T.Vector3());camera.position.copy(center).add(new T.Vector3(-6,2.4,12));camera.lookAt(center);camera.updateMatrixWorld(true);let half=0;for(const x of [focus.min.x,focus.max.x])for(const y of [focus.min.y,focus.max.y])for(const z of [focus.min.z,focus.max.z]){const p=new T.Vector3(x,y,z).applyMatrix4(camera.matrixWorldInverse);half=Math.max(half,Math.abs(p.x),Math.abs(p.y));}camera.left=-half*1.1;camera.right=half*1.1;camera.top=half*1.1;camera.bottom=-half*1.1;}
 camera.updateProjectionMatrix();scene.updateMatrixWorld(true);
 const width=280,heightPx=catalog?280:400,triangles=[];
 scene.traverseVisible(mesh=>{
  if(!mesh.isMesh)return;if(mesh.isSkinnedMesh)mesh.skeleton.update();const geometry=mesh.geometry,index=geometry.index,count=index?.count||geometry.attributes.position.count,cache=new Map();
  const vertex=i=>{if(!cache.has(i)){const p=mesh.getVertexPosition(i,new T.Vector3()).applyMatrix4(mesh.matrixWorld).project(camera);cache.set(i,{x:(p.x+1)*width/2,y:(1-p.y)*heightPx/2,z:p.z});}return cache.get(i);};
  for(let k=0;k<count;k+=3){
   const ids=[0,1,2].map(j=>index?index.getX(k+j):k+j),p=ids.map(vertex),material=Array.isArray(mesh.material)?mesh.material[geometry.groups.find(g=>k>=g.start&&k<g.start+g.count)?.materialIndex||0]:mesh.material;
   if(!material||material.opacity===0||p.some(v=>!Number.isFinite(v.x)||v.z< -1||v.z>1))continue;
   const cross=(p[1].x-p[0].x)*(p[2].y-p[0].y)-(p[1].y-p[0].y)*(p[2].x-p[0].x);if(Math.abs(cross)<.001||material.side!==T.DoubleSide&&cross>=0)continue;
   let tex,uv;const normal=geometry.attributes.epikBodyNormal,body=geometry.attributes.epikBodyPosition;
   if(mesh.userData.body&&normal&&body){const f=surfaceFace(new T.Vector3().fromBufferAttribute(normal,ids[0]));tex=bodyTexture(mesh,f);uv=ids.map(i=>bodyUV(new T.Vector3().fromBufferAttribute(body,i),f));}
   else if(material.map?.userData.svgURI&&geometry.attributes[material.map.channel?'uv'+material.map.channel:'uv']){material.map.updateMatrix();tex=texture(`<image href="${material.map.userData.svgURI}" width="1" height="1" preserveAspectRatio="none"${material.map.magFilter===T.NearestFilter?' style="image-rendering:pixelated"':''}/>`);uv=ids.map(i=>{const v=new T.Vector2().fromBufferAttribute(geometry.attributes[material.map.channel?'uv'+material.map.channel:'uv'],i);material.map.transformUv(v);return [v.x,v.y];});}
   // Body textures already contain their skin background under clothing.
   // Painting a second polygon between textured faces exposes skin along seams.
   triangles.push({mesh:mesh.uuid,p,z:p.reduce((s,v)=>s+v.z,0)/3,tex,uv,color:'#'+(material.color?.getHexString()||'aaaaaa'),opacity:material.opacity??1});
  }
 });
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
