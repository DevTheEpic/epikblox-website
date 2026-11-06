import * as T from 'three';
import {addRevivalTerrain105} from './terrain105.js?v=105';
import {WATER106,waveFrequency106,isUnderwater106} from './terrain-water106-config.js?v=106';

export function simplifyMaterials106(material){
 const original=material.onBeforeCompile;
 material.userData.style106={grassTexture:1,rockTexture:1,sandTexture:1,normalDetail:1,grassSpecular:0,rockSpecular:.1,sandSpecular:.04};
 material.customProgramCacheKey=()=> 'epik-original-textures-matte107';
 material.onBeforeCompile=shader=>{
  original(shader);
  const anchor='float specularStrength=terrainParams105.r;';
  if(shader.fragmentShader.split(anchor).length!==2)throw Error('Terrain107 specular boundary changed');
  shader.fragmentShader='float terrainSpecular107(vec4 uv){return uv.w<.3?0.0:uv.z>.6?.1:.04;}\n'+shader.fragmentShader;
  shader.fragmentShader=shader.fragmentShader.replace(anchor,'float specularStrength=terrainParams105.r*dot(vec3(terrainSpecular107(vTerrainUv0),terrainSpecular107(vTerrainUv1),terrainSpecular107(vTerrainUv2)),vTerrainWeights);');
 };
 material.needsUpdate=true;
}

export function installWater106(water,terrain,scene,skyScene,depthAt){
 const material=water.material,u=material.uniforms;
 const replace=(source,from,to)=>{if(source.split(from).length!==2)throw Error('Water106 shader boundary changed');return source.replace(from,to);};
 const declarations='uniform float waveFrequency106;uniform float waveHeight106;uniform float waveSpeed106;uniform float underwater106;\n';
 material.vertexShader=declarations+replace(material.vertexShader,
  'p.z+=(sin(p.x*.09+time*1.5)+sin(-p.y*.13+p.x*.025-time*1.1))*.16*shore;',
  'float phase=time*waveSpeed106*waveFrequency106; p.z+=(sin((-p.y-p.x)*waveFrequency106-phase)+sin((-p.y+p.x)*waveFrequency106+phase))*waveHeight106*shore;');
 material.fragmentShader=declarations+replace(material.fragmentShader,
  'float a=cos(waterWorld.x*.09+time*1.5),b=cos(waterWorld.z*.13+waterWorld.x*.025-time*1.1);',
  'float phase=time*waveSpeed106*waveFrequency106;float a=cos((waterWorld.z-waterWorld.x)*waveFrequency106-phase),b=cos((waterWorld.z+waterWorld.x)*waveFrequency106+phase);');
 material.fragmentShader=replace(material.fragmentShader,
  'vec2(a*.0144+b*.004,b*.0208)+rippleNormal.xy*.3',
  'vec2(-a+b,a+b)*waveFrequency106*waveHeight106+rippleNormal.xy*.25');
 // Blue water volume remains visible when looking up from below the surface.
 material.fragmentShader=replace(material.fragmentShader,
  'gl_FragColor=vec4(result,mix(opacity,1.0,fresnel));',
  'gl_FragColor=vec4(mix(result,color*.75,underwater106*.55),mix(mix(opacity,1.0,fresnel),1.0,underwater106));');
 Object.assign(u,{waveFrequency106:{value:waveFrequency106},waveHeight106:{value:WATER106.height},waveSpeed106:{value:WATER106.speed},underwater106:{value:0}});
 u.color.value.setHex(WATER106.color);material.name='Revival waves and water 106';material.needsUpdate=true;
 // Displacement must be included in culling bounds, especially at the shoreline.
 water.geometry.computeBoundingSphere();water.geometry.boundingSphere.radius+=WATER106.height*2;
 const color=new T.Color(WATER106.color),density=1-WATER106.transparency,far=10+190*WATER106.transparency;
 const fog=new T.Fog(color,-far*density/(1-density),far);
 let underwater=false,previousBackground=null,previousSkyVisible=true,previousFog=scene.fog;
 function restore(){scene.fog=scene.userData.ambienceFog||previousFog;scene.background=previousBackground;if(skyScene)skyScene.visible=previousSkyVisible;}
 return {update(camera){
  const next=isUnderwater106(camera.position,terrain,u.time.value,depthAt(terrain,camera.position.x,camera.position.z),underwater);
  if(next&&!underwater){previousBackground=scene.background;previousSkyVisible=skyScene?.visible??true;}
  if(!next&&underwater)restore();
  underwater=next;u.underwater106.value=Number(next);scene.userData.underwater106=next;
  if(next){scene.fog=fog;scene.background=color;if(skyScene)skyScene.visible=false;}
  else scene.fog=scene.userData.ambienceFog||previousFog;
 },dispose(){if(underwater)restore();delete scene.userData.underwater106;}};
}

export async function addRevivalTerrain106(scene,terrain,options={},dependencies){
 const view=await addRevivalTerrain105(scene,terrain,options,dependencies);
 try{
  view.surfaces.forEach(mesh=>simplifyMaterials106(mesh.material));
  const water=view.root.getObjectByName('Water'),effects=installWater106(water,terrain,scene,options.skyScene,dependencies.depthAt);
  view.root.userData.terrainRevision=106;
  return {...view,update(dt,camera){view.update(dt,camera);effects.update(camera);},dispose(){effects.dispose();view.dispose();}};
 }catch(error){view.dispose();throw error;}
}
