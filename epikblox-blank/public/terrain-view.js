import {addRevivalTerrain106} from "./terrain106.js?v=106";
import * as T from 'three';
import {iterateTerrainFaces,waterDepthAt} from './terrain-shape.js';
import {loadClassicMaterial} from './bustus-override.js?v=build-59';
import {materialChoices} from './avatar-materials.js?v=build-59';
import {createTerrainWater} from './terrain-water.js';

export async function addClassicTerrain(scene,terrain,options={}){
 if(!terrain)return null;
 if(terrain.renderProfile==="revival2016")return addRevivalTerrain106(scene,terrain,options,{createWater:createTerrainWater,depthAt:waterDepthAt});
 const root=new T.Group();root.name='Classic terrain';root.userData.worldShadowReceiver=true;
 const materials={},geometries=[],textures=[],surfaces=[];
 const kinds=[...new Set([...terrain.materials,'side'])];
 await Promise.all(kinds.map(async kind=>{
  if(terrain.classicMaterials){
   const id=kind==='side'?'slate':kind,choice=materialChoices.find(m=>m.id===id);
   const template=await loadClassicMaterial(id);materials[kind]=template.clone();materials[kind].color.set(choice?.color||'#a3a2a5');
  }else{
   const file={grass:'grassTop',sand:'sandTop',rock:'graniteTop',side:'grassSide'}[kind];
   const map=await new T.TextureLoader().loadAsync('/assets/terrain/'+file+'.png');map.colorSpace=T.SRGBColorSpace;map.wrapS=map.wrapT=T.RepeatWrapping;map.anisotropy=2;textures.push(map);
   materials[kind]=new T.MeshLambertMaterial({map,color:0xbdbdbd,flatShading:!!terrain.heightfield});
  }
 }));
 const buckets=new Map(),chunk=terrain.heightfield||terrain.classicMaterials?576:Infinity;
 for(const face of iterateTerrainFaces(terrain,{mergeFlat:!!terrain.heightfield})){
  const p=face.points[0],key=face.material+':'+Math.floor((p[0]-terrain.origin[0])/chunk)+':'+Math.floor((p[2]-terrain.origin[1])/chunk);
  if(!buckets.has(key))buckets.set(key,{kind:face.material,positions:[],uv:[],indices:[],vertices:new Map()});const bucket=buckets.get(key);
  for(const v of face.points){
   if(terrain.heightfield){const vertex=Math.round((v[0]-terrain.origin[0])/terrain.cell)+Math.round((v[2]-terrain.origin[1])/terrain.cell)*(terrain.columns+1)+(v[1]===terrain.bottom?(terrain.columns+1)*(terrain.rows+1):0);if(bucket.vertices.has(vertex)){bucket.indices.push(bucket.vertices.get(vertex));continue;}const index=bucket.positions.length/3;bucket.vertices.set(vertex,index);bucket.indices.push(index);}
   bucket.positions.push(...v);bucket.uv.push(...(face.material==='side'?[(v[0]+v[2])/8,v[1]/16]:terrain.classicMaterials?[v[0],-v[2]]:[-v[0]/16,-v[2]/16]));
  }
 }
 for(const {kind,positions,uv,indices} of buckets.values()){
  const geometry=new T.BufferGeometry();geometries.push(geometry);geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));if(indices.length)geometry.setIndex(indices);geometry.computeVertexNormals();geometry.computeBoundingSphere();
  const mesh=new T.Mesh(geometry,materials[kind]);mesh.receiveShadow=true;mesh.userData.terrainSurface=true;root.add(mesh);surfaces.push(mesh);
 }
 const water=createTerrainWater(terrain,options);root.add(water.mesh);scene.add(root);
 const fog=new T.Fog(0x378bab,2,65),previousFog=scene.fog;
 return {root,surfaces,update(dt,camera){water.update(dt);const p=camera.position;scene.fog=p.y<terrain.waterLevel&&waterDepthAt(terrain,p.x,p.z)>0?fog:(scene.userData.ambienceFog||previousFog);},
  dispose(){root.removeFromParent();scene.fog=scene.userData.ambienceFog||previousFog;water.dispose();geometries.forEach(g=>g.dispose());Object.values(materials).forEach(m=>m.dispose());textures.forEach(t=>t.dispose());}};
}
