import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {createClassicNameplate} from './classic-nameplate.js';

export function createSpawnShield(model,parts){
  const material=new T.MeshBasicMaterial({color:0xff0000,transparent:true,opacity:.85,depthWrite:false});
  const outlines=[];
  for(const part of Object.values(parts)){
    let joint=part;
    if(part.isSkinnedMesh){
      const {skinIndex,skinWeight}=part.geometry.attributes,weights=new Float64Array(part.skeleton.bones.length);
      for(let i=0;i<skinIndex.count;i++)for(let j=0;j<4;j++)weights[skinIndex.getComponent(i,j)]+=skinWeight.getComponent(i,j);
      joint=part.skeleton.bones[weights.indexOf(Math.max(...weights))];
    }
    const box=new T.Box3().setFromObject(part).expandByScalar(.025),size=box.getSize(new T.Vector3()),center=box.getCenter(new T.Vector3());
    const edges=[],thickness=.075;
    for(let axis=0;axis<3;axis++)for(const a of [-1,1])for(const b of [-1,1]){
      const dimensions=[thickness,thickness,thickness];dimensions[axis]=size.getComponent(axis)+thickness;
      const at=center.clone(),i=(axis+1)%3,j=(axis+2)%3;
      at.setComponent(i,at.getComponent(i)+a*size.getComponent(i)/2);
      at.setComponent(j,at.getComponent(j)+b*size.getComponent(j)/2);
      edges.push(new T.BoxGeometry(...dimensions).translate(at.x,at.y,at.z));
    }
    const geometry=mergeGeometries(edges);edges.forEach(g=>g.dispose());geometry.applyMatrix4(joint.matrixWorld.clone().invert());
    const outline=new T.Mesh(geometry,material);outline.name='SpawnForceField';outline.userData.spawnShield=true;outline.visible=false;outline.castShadow=false;joint.add(outline);outlines.push(outline);
  }
  return {outlines,material,dispose(){for(const outline of outlines){outline.removeFromParent();outline.geometry.dispose();}material.dispose();}};
}

export function createClassicExtras(scene,camera,local,options={}){
  const entries=new Map();
  const ring=new T.Mesh(new T.RingGeometry(.65,1,24),new T.MeshBasicMaterial({color:0x00ff00,side:T.DoubleSide,depthWrite:false}));
  ring.rotation.x=-Math.PI/2;ring.visible=false;scene.add(ring);
  function status(actor,data){
    let entry=entries.get(actor);
    if(!entry){
      const shield=actor.spawnShield;
      entry={shield,nameplate:createClassicNameplate(actor,options),protected:false};entries.set(actor,entry);
    }
    entry.protected=!!data.protected&&!data.dead;
    entry.nameplate.status(data);
  }
  function remove(actor){const e=entries.get(actor);if(!e)return;e.nameplate.dispose();e.shield.dispose();entries.delete(actor);}
  return{
    status,remove,
    destination(p){ring.visible=!!p;if(p)ring.position.set(p.x,p.y+.04,p.z);},
    update(time){for(const [actor,e] of entries){e.nameplate.update(camera,actor!==local);for(const outline of e.shield.outlines)outline.visible=e.protected;e.shield.material.color.setHSL((time*.8)%1,1,.5);e.shield.material.opacity=.65+.35*Math.abs(Math.sin(time*9));}},
    destroy(){for(const actor of entries.keys())remove(actor);ring.removeFromParent();ring.geometry.dispose();ring.material.dispose();}
  };
}
