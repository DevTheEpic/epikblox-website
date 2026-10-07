import * as T from 'three';
import {terrainFaces,waterDepthAt} from './terrain-shape.js';
import {loadClassicMaterial} from './bustus-override.js';
import {materialChoices} from './avatar-materials.js';
import {createTerrainWater} from './terrain-water.js';

export async function addClassicTerrain(scene,terrain,options={}){
 if(!terrain)return null;
 const root=new T.Group();root.name='Classic terrain';root.userData.worldShadowReceiver=true;
 const materials={},geometries=[],textures=[],surfaces=[];
 const allFaces=terrainFaces(terrain),kinds=[...new Set(allFaces.map(f=>f.material))];
 await Promise.all(kinds.map(async kind=>{
  if(terrain.classicMaterials){
   const id=kind==='side'?'slate':kind,choice=materialChoices.find(m=>m.id===id);
   const template=await loadClassicMaterial(id);materials[kind]=template.clone();materials[kind].color.set(choice?.color||'#a3a2a5');
  }else{
   const file={grass:'grassTop',sand:'sandTop',rock:'graniteTop',side:'grassSide'}[kind];
   const map=await new T.TextureLoader().loadAsync('/assets/terrain/'+file+'.png');map.colorSpace=T.SRGBColorSpace;map.wrapS=map.wrapT=T.RepeatWrapping;map.anisotropy=2;textures.push(map);
   materials[kind]=new T.MeshLambertMaterial({map,color:0xbdbdbd});
  }
 }));
 const buckets=new Map(),chunk=terrain.classicMaterials?terrain.cell*48:Infinity;
 for(const face of allFaces){
  const p=face.points[0],key=face.material+':'+Math.floor((p[0]-terrain.origin[0])/chunk)+':'+Math.floor((p[2]-terrain.origin[1])/chunk);
  if(!buckets.has(key))buckets.set(key,{kind:face.material,positions:[],uv:[]});const bucket=buckets.get(key);
  for(const v of face.points){bucket.positions.push(...v);bucket.uv.push(...(face.material==='side'?[(v[0]+v[2])/8,v[1]/16]:terrain.classicMaterials?[v[0],-v[2]]:[-v[0]/16,-v[2]/16]));}
 }
 for(const {kind,positions,uv} of buckets.values()){
  const geometry=new T.BufferGeometry();geometries.push(geometry);geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geometry.computeVertexNormals();geometry.computeBoundingSphere();
  const mesh=new T.Mesh(geometry,materials[kind]);mesh.receiveShadow=true;mesh.userData.terrainSurface=true;root.add(mesh);surfaces.push(mesh);
 }
 const water=createTerrainWater(terrain,options);root.add(water.mesh);scene.add(root);
 const fog=new T.Fog(0x378bab,2,65),previousFog=scene.fog;
 return {root,surfaces,update(dt,camera){water.update(dt);const p=camera.position;scene.fog=p.y<terrain.waterLevel&&waterDepthAt(terrain,p.x,p.z)>0?fog:previousFog;},
  dispose(){root.removeFromParent();scene.fog=previousFog;water.dispose();geometries.forEach(g=>g.dispose());Object.values(materials).forEach(m=>m.dispose());textures.forEach(t=>t.dispose());}};
}
