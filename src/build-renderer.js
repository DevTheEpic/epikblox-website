import * as T from 'three';
import {partGeometry} from './build-geometry.js';
import {applySurfaceMaterial} from '../epikblox-blank/public/surface-shader.js';

// True instancing stays one draw per group even without WEBGL_multi_draw.
// Dimensions live in instance matrices, so resizing never rebuilds geometry.
export function createBuildRenderer(scene,studs,inlets,maxParts=1500){
  const groups=new Map(),entries=new Map(),matrix=new T.Matrix4(),position=new T.Vector3(),rotation=new T.Quaternion(),size=new T.Vector3(),color=new T.Color();
  function group(shape,surface,kind){
    const key=shape+':'+surface+':'+kind;if(groups.has(key))return groups.get(key);
    const source=partGeometry({shape,s:[1,1,1]}),raw=source.index?source.toNonIndexed():source;
    const ranges=shape===1?raw.groups.filter(face=>{
      const faceKind=surface==='studs'?(face.materialIndex===2?'studs':face.materialIndex===3?'inlets':'plain'):'plain';return faceKind===kind;
    }):[{start:0,count:raw.attributes.position.count}];
    const geometry=new T.BufferGeometry();
    for(const name of ['position','normal','uv']){
      const attribute=raw.attributes[name],values=[];
      for(const {start,count} of ranges)for(let i=start*attribute.itemSize;i<(start+count)*attribute.itemSize;i++)values.push(attribute.array[i]);
      geometry.setAttribute(name,new T.Float32BufferAttribute(values,attribute.itemSize));
    }
    raw.dispose();if(raw!==source)source.dispose();
    const material=new T.MeshPhongMaterial({color:0xffffff,shininess:35,specular:0x777777});
    if(kind!=='plain'){
      applySurfaceMaterial(material,kind==='studs'?studs:inlets,kind);
      const compile=material.onBeforeCompile,key=material.customProgramCacheKey();
      material.onBeforeCompile=function(shader,renderer){
        compile.call(this,shader,renderer);
        // Top/bottom UVs retain one stud per unit when a brick is resized.
        shader.vertexShader=shader.vertexShader.replace('#include <uv_vertex>',`#include <uv_vertex>
          #if defined(USE_MAP) && defined(USE_INSTANCING)
          vMapUv = (mapTransform * vec3(uv * vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[2].xyz)),1.0)).xy;
          #endif`);
      };
      material.customProgramCacheKey=()=>key+'|build-instanced-1';
    }
    const mesh=new T.InstancedMesh(geometry,material,maxParts);mesh.count=0;
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);mesh.frustumCulled=false;
    mesh.castShadow=false;mesh.receiveShadow=true;mesh.userData.worldShadowReceiver=true;
    scene.add(mesh);const result={mesh,members:[]};groups.set(key,result);return result;
  }
  function changed(mesh,instance){
    mesh.instanceMatrix.addUpdateRange(instance*16,16);mesh.instanceMatrix.needsUpdate=true;
    mesh.instanceColor.addUpdateRange(instance*3,3);mesh.instanceColor.needsUpdate=true;
    mesh.boundingBox=null;mesh.boundingSphere=null;
  }
  function remove(id){
    const entry=entries.get(id);if(!entry)return;
    for(const {g,instance} of entry.pieces){
      const last=g.members.pop(),mesh=g.mesh;
      if(last.instance!==instance){
        mesh.getMatrixAt(last.instance,matrix);mesh.setMatrixAt(instance,matrix);
        mesh.getColorAt(last.instance,color);mesh.setColorAt(instance,color);
        last.instance=instance;g.members[instance]=last;changed(mesh,instance);
      }
      mesh.count=g.members.length;mesh.boundingBox=null;mesh.boundingSphere=null;
    }
    entries.delete(id);
  }
  function sync(part){
    const surface=part.shape===1?part.surface:'smooth',key=part.shape+':'+surface;
    let entry=entries.get(part.id);
    if(entry?.key!==key){
      remove(part.id);
      const kinds=part.shape===1&&surface==='studs'?['plain','studs','inlets']:['plain'];
      entry={key,pieces:kinds.map(kind=>{const g=group(part.shape,surface,kind),piece={g,instance:g.members.length};g.members.push(piece);g.mesh.count=g.members.length;return piece;})};entries.set(part.id,entry);
    }
    const state=JSON.stringify([part.p,part.q,part.s,part.color]);if(entry.state===state)return;entry.state=state;
    matrix.compose(position.fromArray(part.p),rotation.fromArray(part.q),size.fromArray(part.s));color.set(part.color);
    for(const {g,instance} of entry.pieces){g.mesh.setMatrixAt(instance,matrix);g.mesh.setColorAt(instance,color);changed(g.mesh,instance);}
  }
  return {sync,remove,get meshes(){return [...groups.values()].map(g=>g.mesh);},dispose(){for(const {mesh} of groups.values()){mesh.removeFromParent();mesh.dispose();mesh.geometry.dispose();mesh.material.dispose();}entries.clear();groups.clear();}};
}
