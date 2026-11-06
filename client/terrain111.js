import * as T from 'three';
import {buildTerrain105} from '/terrain105-shape.js';
import {waterDepthAt} from '/terrain-shape.js';
import {installWater106} from '/terrain106.js';
import {createTerrainWater} from './terrain-water111.js';
const varyings='varying vec4 vTerrainUv0;varying vec4 vTerrainUv1;varying vec4 vTerrainUv2;varying vec3 vTerrainWeights;\n';
export function terrainMaterial111(textures){
 const material=new T.MeshPhongMaterial({color:0xffffff,specular:0x111111,shininess:8});
 material.name='EpikBlox supplied matte terrain';
 material.customProgramCacheKey=()=> 'epik-supplied-terrain111';
 material.onBeforeCompile=shader=>{
  for(const name of ['grass','rock','sand'])shader.uniforms[name+'111']={value:textures[name]};
  shader.vertexShader=varyings+'attribute vec4 terrainUv0;attribute vec4 terrainUv1;attribute vec4 terrainUv2;attribute vec3 terrainWeights;\n'+shader.vertexShader;
  shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvTerrainUv0=terrainUv0;vTerrainUv1=terrainUv1;vTerrainUv2=terrainUv2;vTerrainWeights=terrainWeights;');
  shader.fragmentShader=varyings+`uniform sampler2D grass111;uniform sampler2D rock111;uniform sampler2D sand111;
   vec4 terrain111(vec4 uv){if(uv.w<.3)return texture2D(grass111,uv.xy);if(uv.z>.6)return texture2D(rock111,uv.xy);return texture2D(sand111,uv.xy);}
  `+shader.fragmentShader;
  shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>','diffuseColor*=terrain111(vTerrainUv0)*vTerrainWeights.x+terrain111(vTerrainUv1)*vTerrainWeights.y+terrain111(vTerrainUv2)*vTerrainWeights.z;');
  shader.fragmentShader=shader.fragmentShader.replace('#include <specularmap_fragment>','float specularStrength=.04;');
 };
 return material;
}
export async function addEpikTerrain111(scene,terrain,options={}){
 const textures={},loader=new T.TextureLoader();let root,geometry,material,water,effects,disposed=false;
 function dispose(){if(disposed)return;disposed=true;effects?.dispose();root?.removeFromParent();water?.dispose();geometry?.dispose();material?.dispose();Object.values(textures).forEach(t=>t.dispose());}
 try{
  for(const name of ['grass','rock','sand','water']){
   const texture=await loader.loadAsync('/assets/terrain111/'+name+'.png');textures[name]=texture;
   texture.colorSpace=T.SRGBColorSpace;texture.wrapS=texture.wrapT=T.RepeatWrapping;texture.anisotropy=4;
  }
  geometry=new T.BufferGeometry();
  for(const [name,values]of Object.entries(buildTerrain105(terrain)))geometry.setAttribute(name,new T.Float32BufferAttribute(values,name.startsWith('terrainUv')?4:3));
  geometry.computeBoundingSphere();material=terrainMaterial111(textures);
  const mesh=new T.Mesh(geometry,material);mesh.receiveShadow=true;mesh.userData.terrainSurface=true;
  root=new T.Group();root.name='EpikBlox terrain';root.userData.worldShadowReceiver=true;root.userData.terrainRevision=111;root.add(mesh);
  water=createTerrainWater(terrain,options);water.mesh.material.uniforms.suppliedWater111.value=textures.water;water.mesh.material.uniforms.suppliedWaterReady111.value=1;
  root.add(water.mesh);scene.add(root);effects=installWater106(water.mesh,terrain,scene,options.skyScene,waterDepthAt);
  return {root,surfaces:[mesh],update(dt,camera){water.update(dt);effects.update(camera);},dispose};
 }catch(error){dispose();throw error;}
}
