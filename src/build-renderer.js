import * as T from 'three';
import {partGeometry} from './build-geometry.js';
import {applySurfaceMaterial} from '../epikblox-blank/public/surface-shader.js';

// Keep editable/pickable meshes separate from the three shared draw batches.
export function createBuildRenderer(scene,studs,inlets,maxParts=1500){
  const groups=new Map(),entries=new Map(),matrix=new T.Matrix4(),position=new T.Vector3(),rotation=new T.Quaternion(),unit=new T.Vector3(1,1,1),color=new T.Color();
  function group(kind){
    if(groups.has(kind))return groups.get(kind);
    const material=new T.MeshPhongMaterial({color:0xffffff,shininess:35,specular:0x777777});
    if(kind!=='plain')applySurfaceMaterial(material,kind==='studs'?studs:inlets,kind);
    const mesh=new T.BatchedMesh(maxParts,4096,0,material);
    mesh.frustumCulled=false;mesh.perObjectFrustumCulled=true;mesh.sortObjects=false;
    mesh.castShadow=false;mesh.receiveShadow=true;mesh.userData.worldShadowReceiver=true;
    scene.add(mesh);
    const value={mesh,capacity:4096,geometries:new Map()};groups.set(kind,value);return value;
  }
  function geometryFor(part,kind){
    const g=group(kind),key=part.shape+':'+part.s.join(',')+':'+part.surface;
    let entry=g.geometries.get(key);
    if(!entry){
      const source=partGeometry(part),raw=source.index?source.toNonIndexed():source;
      const ranges=part.shape===1?raw.groups.filter(face=>{
        const surface=part.surface==='studs'?(face.materialIndex===2?'studs':face.materialIndex===3?'inlets':'plain'):'plain';return surface===kind;
      }):[{start:0,count:raw.attributes.position.count}];
      const geometry=new T.BufferGeometry();
      for(const name of ['position','normal','uv']){
        const a=raw.attributes[name],values=[];
        for(const {start,count} of ranges)for(let i=start*a.itemSize;i<(start+count)*a.itemSize;i++)values.push(a.array[i]);
        geometry.setAttribute(name,new T.Float32BufferAttribute(values,a.itemSize));
      }
      const count=geometry.attributes.position.count;
      if(g.mesh.unusedVertexCount<count){g.mesh.optimize();if(g.mesh.unusedVertexCount<count){g.capacity=Math.max(g.capacity*2,g.capacity+count);g.mesh.setGeometrySize(g.capacity,0);}}
      const id=g.mesh.addGeometry(geometry);entry={id,refs:0};g.geometries.set(key,entry);
      geometry.dispose();raw.dispose();if(raw!==source)source.dispose();
    }
    entry.refs++;return {g,key,geometry:entry,instance:g.mesh.addInstance(entry.id)};
  }
  function remove(id){
    const entry=entries.get(id);if(!entry)return;
    for(const piece of entry.pieces){const {g,geometry,key,instance}=piece;g.mesh.deleteInstance(instance);if(--geometry.refs===0){g.mesh.deleteGeometry(geometry.id);g.geometries.delete(key);}}
    entries.delete(id);
  }
  function sync(part){
    const key=part.shape+':'+part.s.join(',')+':'+part.surface;
    let entry=entries.get(part.id);
    if(entry?.key!==key){remove(part.id);const kinds=part.shape===1&&part.surface==='studs'?['plain','studs','inlets']:['plain'];entry={key,pieces:kinds.map(kind=>geometryFor(part,kind))};entries.set(part.id,entry);}
    const state=JSON.stringify([part.p,part.q,part.color]);if(entry.state===state)return;entry.state=state;
    matrix.compose(position.fromArray(part.p),rotation.fromArray(part.q),unit);color.set(part.color);
    for(const {g,instance} of entry.pieces){g.mesh.setMatrixAt(instance,matrix);g.mesh.setColorAt(instance,color);}
  }
  return {sync,remove,get meshes(){return [...groups.values()].map(g=>g.mesh);},dispose(){for(const {mesh} of groups.values()){mesh.removeFromParent();mesh.dispose();mesh.material.dispose();}entries.clear();groups.clear();}};
}
