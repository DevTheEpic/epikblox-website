import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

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

export function createClassicExtras(scene,camera,local){
  const entries=new Map(),point=new T.Vector3();
  const ring=new T.Mesh(new T.RingGeometry(.65,1,24),new T.MeshBasicMaterial({color:0x00ff00,side:T.DoubleSide,depthWrite:false}));
  ring.rotation.x=-Math.PI/2;ring.visible=false;scene.add(ring);
  function status(actor,data){
    let entry=entries.get(actor);
    if(!entry){
      const shield=actor.spawnShield;
      const canvas=document.createElement('canvas');canvas.width=256;canvas.height=80;
      const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;
      const label=new T.Sprite(new T.SpriteMaterial({map:texture,transparent:true,depthWrite:false}));label.scale.set(5.6,1.75,1);label.position.y=7.3;actor.root.add(label);
      entry={shield,label,canvas,texture,key:'',protected:false};entries.set(actor,entry);
    }
    entry.protected=!!data.protected&&!data.dead;
    const ratio=T.MathUtils.clamp((data.health||0)/(data.maxHealth||100),0,1),key=[data.name,data.nameColor,Math.round(ratio*100)].join(':');
    if(key!==entry.key){
      entry.key=key;const ctx=entry.canvas.getContext('2d');ctx.clearRect(0,0,256,80);ctx.font='bold 27px EpikFont,Arial';ctx.textAlign='center';ctx.lineWidth=3;ctx.strokeStyle='#333';ctx.strokeText(data.name||'',128,30,250);ctx.fillStyle=data.nameColor||'#fff';ctx.fillText(data.name||'',128,30,250);
      ctx.fillStyle='#303030';ctx.fillRect(57,45,142,13);ctx.fillStyle='#ea2424';ctx.fillRect(59,47,138,9);ctx.fillStyle='#71d400';ctx.fillRect(59,47,138*ratio,9);entry.texture.needsUpdate=true;
    }
  }
  function remove(actor){const e=entries.get(actor);if(!e)return;e.label.removeFromParent();e.shield.dispose();e.texture.dispose();e.label.material.dispose();entries.delete(actor);}
  return{
    status,remove,
    destination(p){ring.visible=!!p;if(p)ring.position.set(p.x,p.y+.04,p.z);},
    update(time){for(const [actor,e] of entries){actor.root.getWorldPosition(point);e.label.visible=actor!==local&&!actor.dead&&point.distanceTo(camera.position)<85;for(const outline of e.shield.outlines)outline.visible=e.protected;e.shield.material.color.setHSL((time*.8)%1,1,.5);e.shield.material.opacity=.65+.35*Math.abs(Math.sin(time*9));}},
    destroy(){for(const actor of entries.keys())remove(actor);ring.removeFromParent();ring.geometry.dispose();ring.material.dispose();}
  };
}
