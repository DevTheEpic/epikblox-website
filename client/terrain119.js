import * as T from 'three';
import {TERRAIN119,terrainChunks119} from './terrain119-shape.js';
import {createWater119} from './terrain-water119.js';
import {graphicsProfile} from '/graphics91.js?v=91';
// World-space projection and common normals keep chunk/material boundaries continuous.
const declarations=`varying vec3 terrainPosition119;varying vec3 terrainNormal119;varying vec3 terrainBlend119;`;
const sampling=`
vec3 axes119(vec3 n){vec3 a=pow(abs(n),vec3(4.0));return a/max(dot(a,vec3(1.0)),.0001);}
vec4 sample119(sampler2D tex,vec3 p,vec3 a){vec4 c=vec4(0.0);if(a.x>.001)c+=texture2D(tex,p.zy)*a.x;if(a.y>.001)c+=texture2D(tex,p.xz)*a.y;if(a.z>.001)c+=texture2D(tex,p.xy)*a.z;return c;}
vec3 normalDetail119(sampler2D tex,vec3 p,vec3 a,vec3 n){
 vec2 x=texture2D(tex,p.zy).xy*2.0-1.0,y=texture2D(tex,p.xz).xy*2.0-1.0,z=texture2D(tex,p.xy).xy*2.0-1.0;
 vec3 d=vec3(0.0,x.y,x.x)*a.x+vec3(y.x,0.0,y.y)*a.y+vec3(z.x,z.y,0.0)*a.z;
 return d-n*dot(d,n);
}`;
export function terrainMaterial119(textures){
 const material=new T.MeshStandardMaterial({color:0xffffff,metalness:0,roughness:1});
 material.userData.detail119={value:1};material.name='EpikBlox continuous matte terrain';material.customProgramCacheKey=()=> 'epik-terrain119-v1';
 material.onBeforeCompile=shader=>{
  shader.uniforms.detail119=material.userData.detail119;
  for(const [key,value] of Object.entries(textures))shader.uniforms[key+'119']={value};
  shader.vertexShader=declarations+'attribute vec3 terrainWeights;\n'+shader.vertexShader;
  shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nterrainPosition119=(modelMatrix*vec4(position,1.0)).xyz;terrainNormal119=normalize(mat3(modelMatrix)*normal);terrainBlend119=terrainWeights;');
  shader.fragmentShader='uniform float detail119;\n'+declarations+Object.keys(textures).map(key=>'uniform sampler2D '+key+'119;').join('\n')+sampling+'\n'+shader.fragmentShader;
  let sample='vec3 baseNormal119=normalize(terrainNormal119),axis119=axes119(baseNormal119),color119=vec3(0.0),bump119=vec3(0.0);float rough119=0.0;';
  ['grass','rock','sand'].forEach((kind,i)=>{
   const weight=['x','y','z'][i],scale=TERRAIN119.textureScale[i],strength=TERRAIN119.normalStrength[i],minimum=[.88,.8,.9][i];
   sample+=`if(terrainBlend119.${weight}>.001){vec3 p119=terrainPosition119/${scale.toFixed(1)};
    color119+=sample119(${kind}Color119,p119,axis119).rgb*terrainBlend119.${weight};
    if(detail119>.5){rough119+=max(${minimum},sample119(${kind}Roughness119,p119,axis119).r)*terrainBlend119.${weight};
    bump119+=normalDetail119(${kind}Normal119,p119,axis119,baseNormal119)*${strength}*terrainBlend119.${weight};}else{rough119+=terrainBlend119.${weight};}}`;
  });
  shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',sample+'\ndiffuseColor.rgb*=color119;');
  shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>','float roughnessFactor=clamp(rough119,.8,1.0);');
  shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>','normal=normalize(mat3(viewMatrix)*normalize(baseNormal119+bump119));');
 };
 return material;
}
export async function addEpikTerrain119(scene,terrain,options={}){
 if(!terrain)return null;
 const textures={},materials=[],geometries=[],surfaces=[],root=new T.Group();let water,disposed=false;
 root.name='EpikBlox terrain';root.userData.worldShadowReceiver=true;root.userData.terrainRevision=119;
 function dispose(){if(disposed)return;disposed=true;water?.dispose();root.removeFromParent();for(const g of geometries)g.dispose();for(const m of materials)m.dispose();for(const t of Object.values(textures))t.dispose();}
 try{
  const loader=new T.TextureLoader(),tasks=[];
  for(const kind of ['grass','rock','sand'])for(const map of ['Color','Normal','Roughness']){
   const key=kind+map,url=options.texturePaths?.[key]||`/assets/terrain119/${kind}-${map.toLowerCase()}.jpg`;
   tasks.push(loader.loadAsync(url).then(texture=>{textures[key]=texture;texture.colorSpace=map==='Color'?T.SRGBColorSpace:T.NoColorSpace;texture.wrapS=texture.wrapT=T.RepeatWrapping;texture.anisotropy=4;}));
  }
  // Wait for every load before disposal so a rejected image cannot leak later loads.
  const results=await Promise.allSettled(tasks),failed=results.find(r=>r.status==='rejected');if(failed)throw failed.reason;
  const primary=terrainMaterial119(textures);materials.push(primary);
  const custom=new Map();
  for(const kind of new Set(terrain.materials))if(kind&&!['grass','rock','sand','side'].includes(kind)){
   // Retain authored special surfaces in older maps while sharing the new geometry.
   const [{loadClassicMaterial},{materialChoices}]=await Promise.all([import('/bustus-override.js?v=build-59'),import('/avatar-materials.js?v=build-59')]);
   const material=(await loadClassicMaterial(kind)).clone();material.color.set(materialChoices.find(m=>m.id===kind)?.color||'#a3a2a5');material.flatShading=false;custom.set(kind,materials.length);materials.push(material);
  }
  let count=0;
  for(const chunk of terrainChunks119(terrain)){
   const geometry=new T.BufferGeometry();geometries.push(geometry);
   geometry.setAttribute('position',new T.BufferAttribute(chunk.position,3));geometry.setAttribute('normal',new T.BufferAttribute(chunk.normal,3));geometry.setAttribute('terrainWeights',new T.BufferAttribute(chunk.terrainWeights,3));geometry.setIndex(new T.BufferAttribute(chunk.index,1));
   if(custom.size){
    const uv=new Float32Array(chunk.position.length/3*2);for(let i=0;i<uv.length/2;i++){uv[i*2]=chunk.position[i*3];uv[i*2+1]=-chunk.position[i*3+2];}geometry.setAttribute('uv',new T.BufferAttribute(uv,2));
    if(chunk.top){let start=0,last=-1;for(let cell=0;cell<chunk.width*chunk.height;cell++){
     const kind=terrain.materials[(chunk.z+Math.floor(cell/chunk.width))*terrain.columns+chunk.x+cell%chunk.width],next=custom.get(kind)||0;
     if(next!==last){if(last!==-1)geometry.addGroup(start,cell*6-start,last);start=cell*6;last=next;}
    }geometry.addGroup(start,chunk.index.length-start,last);}else geometry.addGroup(0,chunk.index.length,0);
   }
   geometry.computeBoundingSphere();geometry.computeBoundingBox();
   const mesh=new T.Mesh(geometry,custom.size?materials:primary);mesh.receiveShadow=true;mesh.onBeforeRender=renderer=>{primary.userData.detail119.value=Number(graphicsProfile(renderer).studRelief);};mesh.userData.terrainSurface=true;mesh.name=chunk.top?`Terrain ${chunk.x},${chunk.z}`:'Terrain boundary';root.add(mesh);surfaces.push(mesh);
   if(++count%8===0)await new Promise(resolve=>setTimeout(resolve,0));
  }
  water=await createWater119(terrain,scene,options);root.add(water.group);scene.add(root);
  return {root,surfaces,update(dt,camera){water.update(dt,camera);},dispose};
 }catch(error){dispose();throw error;}
}
