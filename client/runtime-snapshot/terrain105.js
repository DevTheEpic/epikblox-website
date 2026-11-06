import * as T from 'three';
import {buildTerrain105} from './terrain105-shape.js?v=105';
import {graphicsProfile} from './graphics91.js?v=91';
const declaration=`
varying vec4 vTerrainUv0;varying vec4 vTerrainUv1;varying vec4 vTerrainUv2;
varying vec3 vTerrainWeights;varying vec3 vTerrainTop;varying vec3 vTerrainNormal;
`;
const fragment=`
uniform sampler2D terrainDiffuse105;uniform sampler2D terrainNormal105;uniform sampler2D terrainSpecular105;
uniform float terrainDetail105;
vec4 terrainSample105(sampler2D tex,vec4 uv){
 vec2 scale=vec2(512.0/2046.0,512.0/1364.0);vec2 gradients=uv.xy*scale;
 return textureGrad(tex,fract(uv.xy)*scale+uv.zw,dFdx(gradients),dFdy(gradients));
}
vec4 terrainBlend105(sampler2D tex){return terrainSample105(tex,vTerrainUv0)*vTerrainWeights.x+terrainSample105(tex,vTerrainUv1)*vTerrainWeights.y+terrainSample105(tex,vTerrainUv2)*vTerrainWeights.z;}
`;
export function terrainMaterial105(textures){
 const uniforms={terrainDiffuse105:{value:textures.diffuse},terrainNormal105:{value:textures.normal},terrainSpecular105:{value:textures.specular},terrainDetail105:{value:1}};
 const material=new T.MeshPhongMaterial({color:0xffffff,specular:0xffffff,shininess:24});
 material.name='Revival smooth terrain 105';material.userData.terrain105=uniforms;
 material.customProgramCacheKey=()=> 'epik-revival-terrain105';
 material.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,uniforms);
  shader.vertexShader=declaration+'attribute vec4 terrainUv0;attribute vec4 terrainUv1;attribute vec4 terrainUv2;attribute vec3 terrainWeights;attribute vec3 terrainTop;\n'+shader.vertexShader;
  shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvTerrainUv0=terrainUv0;vTerrainUv1=terrainUv1;vTerrainUv2=terrainUv2;vTerrainWeights=terrainWeights;vTerrainTop=terrainTop;vTerrainNormal=mat3(modelMatrix)*normal;');
  shader.fragmentShader=declaration+fragment+shader.fragmentShader;
  shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>','diffuseColor *= terrainBlend105(terrainDiffuse105);\nvec4 terrainParams105=vec4(0.0);if(terrainDetail105>.5)terrainParams105=terrainBlend105(terrainSpecular105);');
  shader.fragmentShader=shader.fragmentShader.replace('#include <specularmap_fragment>','float specularStrength=terrainParams105.r;');
  shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`
   if(terrainDetail105>.5){
    vec2 xy=terrainBlend105(terrainNormal105).rg*2.0-1.0;
    vec3 tn=vec3(xy,sqrt(max(0.0,1.0-dot(xy,xy)))),n=normalize(vTerrainNormal);
    float top=dot(vTerrainTop,vTerrainWeights);
    vec3 tangent=mix(vec3(n.z,0.0,-n.x),vec3(n.y,-n.x,0.0),top);
    vec3 bitangent=mix(vec3(0.0,-1.0,0.0),vec3(0.0,-n.z,n.y),top);
    normal=normalize(mat3(viewMatrix)*(tangent*tn.x+bitangent*tn.y+n*tn.z));
   }`);
  shader.fragmentShader=shader.fragmentShader.replace('#include <lights_phong_fragment>','#include <lights_phong_fragment>\nmaterial.specularShininess=terrainParams105.g*128.0+.01;');
 };
 return material;
}
export async function addRevivalTerrain105(scene,terrain,options={},dependencies){
 const textures={},loader=new T.TextureLoader();let material,geometry,water,root;const oldFog=scene.fog;
 try{
  // Load sequentially so a failed request can dispose every texture already loaded.
  for(const name of ['diffuse','normal','specular','water']){
   const texture=await loader.loadAsync('/assets/terrain105/'+name+'.png');textures[name]=texture;
   texture.flipY=false;texture.colorSpace=name==='diffuse'?T.SRGBColorSpace:T.NoColorSpace;texture.anisotropy=4;
   if(name==='water'){texture.generateMipmaps=false;texture.minFilter=texture.magFilter=T.LinearFilter;}
  }
  geometry=new T.BufferGeometry();const data=buildTerrain105(terrain);
  for(const [name,values]of Object.entries(data))geometry.setAttribute(name,new T.Float32BufferAttribute(values,name.startsWith('terrainUv')?4:3));
  geometry.computeBoundingSphere();material=terrainMaterial105(textures);
  const mesh=new T.Mesh(geometry,material);mesh.receiveShadow=true;mesh.userData.terrainSurface=true;
  mesh.onBeforeRender=renderer=>{material.userData.terrain105.terrainDetail105.value=graphicsProfile(renderer).level>=4?1:0;};
  root=new T.Group();root.name='Revival smooth terrain';root.userData.worldShadowReceiver=true;root.userData.terrainRevision=105;root.add(mesh);
  water=dependencies.createWater(terrain,options);
  const waterMaterial=water.mesh.material,frameUV='(tile*130.0+1.5+fract(uv)*128.0)/650.0';
  if(!waterMaterial.fragmentShader.includes(frameUV))throw Error('Terrain water frame layout changed');
  waterMaterial.fragmentShader=waterMaterial.fragmentShader.replace(frameUV,'(tile*258.0+1.5+fract(uv)*256.0)/1290.0');
  waterMaterial.uniforms.epikWaterAtlas={value:textures.water};waterMaterial.uniforms.epikWaterReady={value:1};
  waterMaterial.name='Revival terrain water frames';waterMaterial.needsUpdate=true;
  root.add(water.mesh);scene.add(root);
  const underwater=new T.Fog(0x378bab,2,65);let disposed=false;
  return {root,surfaces:[mesh],update(dt,camera){water.update(dt);const p=camera.position;scene.fog=p.y<terrain.waterLevel&&dependencies.depthAt(terrain,p.x,p.z)>0?underwater:(scene.userData.ambienceFog||oldFog);},
   dispose(){if(disposed)return;disposed=true;root.removeFromParent();scene.fog=scene.userData.ambienceFog||oldFog;water.dispose();geometry.dispose();material.dispose();Object.values(textures).forEach(t=>t.dispose());}};
 }catch(error){root?.removeFromParent();water?.dispose();geometry?.dispose();material?.dispose();Object.values(textures).forEach(t=>t.dispose());throw error;}
}
