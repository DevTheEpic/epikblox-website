import * as T from 'three';
import {terrainFaces,waterTriangles,waterDepthAt} from './terrain-shape.js';

export async function addClassicTerrain(scene,terrain) {
  if(!terrain)return null;
  const root=new T.Group();root.name='Classic terrain';
  root.userData.worldShadowReceiver=true;
  const textures={},materials={},geometries=[];
  const loader=new T.TextureLoader();
  await Promise.all(Object.entries({grass:'grassTop',sand:'sandTop',rock:'graniteTop',side:'grassSide'}).map(async([key,file])=>{
    const texture=await loader.loadAsync('/assets/terrain/'+file+'.png');
    texture.colorSpace=T.SRGBColorSpace;texture.wrapS=texture.wrapT=T.RepeatWrapping;
    texture.magFilter=T.LinearFilter;texture.minFilter=T.LinearMipmapLinearFilter;
    texture.anisotropy=2;textures[key]=texture;
    materials[key]=new T.MeshLambertMaterial({map:texture,color:0xbdbdbd});
  }));
  const buckets={grass:[],sand:[],rock:[],side:[]};
  for(const face of terrainFaces(terrain))buckets[face.material].push(face.points);
  for(const [kind,faces] of Object.entries(buckets)) {
    const positions=[],uv=[];
    for(const points of faces)for(const p of points) {
      positions.push(...p);
      // Original importer: sixteen studs per top tile, eight by sixteen on sides.
      if(kind==='side')uv.push((p[0]+p[2])/8,p[1]/16);
      else uv.push(-p[0]/16,-p[2]/16);
    }
    const geometry=new T.BufferGeometry();geometries.push(geometry);
    geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    geometry.computeVertexNormals();geometry.computeBoundingSphere();
    const mesh=new T.Mesh(geometry,materials[kind]);mesh.receiveShadow=true;root.add(mesh);
  }
  const waterGeometry=new T.BufferGeometry();geometries.push(waterGeometry);
  waterGeometry.setAttribute('position',new T.Float32BufferAttribute(waterTriangles(terrain).flat(2),3));
  waterGeometry.computeVertexNormals();waterGeometry.computeBoundingSphere();
  const waterMaterial=new T.MeshPhongMaterial({color:0x2586bb,specular:0xaedff1,shininess:70,transparent:true,opacity:.72,depthWrite:false,side:T.DoubleSide});
  const time={value:0};
  waterMaterial.onBeforeCompile=shader=>{
    shader.uniforms.terrainTime=time;
    shader.vertexShader='varying vec2 terrainWaterXZ;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nterrainWaterXZ=position.xz;');
    shader.fragmentShader='uniform float terrainTime;\nvarying vec2 terrainWaterXZ;\n'+shader.fragmentShader.replace('#include <normal_fragment_begin>',`#include <normal_fragment_begin>
      float sx=cos(terrainWaterXZ.x*.65+terrainWaterXZ.y*.2+terrainTime*1.4)*.075;
      float sz=sin(terrainWaterXZ.y*.8-terrainTime*1.1)*.065;
      normal=normalize(normal+mat3(viewMatrix)*vec3(sx,0.0,sz));`);
  };
  waterMaterial.customProgramCacheKey=()=> 'classic-hills-water-1';
  const water=new T.Mesh(waterGeometry,waterMaterial);water.renderOrder=2;root.add(water);
  scene.add(root);
  const fog=new T.Fog(0x378bab,2,65),previousFog=scene.fog;
  return {
    root,
    update(dt,camera){
      time.value+=dt;
      const p=camera.position;
      scene.fog=p.y<terrain.waterLevel&&waterDepthAt(terrain,p.x,p.z)>0?fog:previousFog;
    },
    dispose(){scene.remove(root);scene.fog=previousFog;geometries.forEach(g=>g.dispose());Object.values(materials).forEach(m=>m.dispose());Object.values(textures).forEach(t=>t.dispose());waterMaterial.dispose();}
  };
}
