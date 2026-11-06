import * as T from 'three';
import {snapshotAvatarMaterial} from './avatar-surfaces.js?v=build-59';

const joints={head:'Neck',torso:'TorsoJoint',rightarm:'RightShoulder',leftarm:'LeftShoulder',rightleg:'RightHip',leftleg:'LeftHip'};

// Freeze the real, currently posed mesh. Artwork coordinates/UVs stay attached
// to its vertices; normals follow the pose instead of being flattened/rebuilt.
export function bakePosedGeometry(source,toPiece=new T.Matrix4()) {
  const geometry=source.geometry.clone(),position=geometry.attributes.position,normal=geometry.attributes.normal;
  const point=new T.Vector3(),direction=new T.Vector3(),transform=new T.Matrix4().multiplyMatrices(toPiece,source.matrixWorld);
  const skin=new T.Matrix4(),bone=new T.Matrix4(),posed=new T.Matrix4(),normalMatrix=new T.Matrix3();
  const indices=geometry.attributes.skinIndex,weights=geometry.attributes.skinWeight;
  if(source.isSkinnedMesh)source.skeleton.update();
  for(let i=0;i<position.count;i++) {
    source.getVertexPosition(i,point).applyMatrix4(transform);position.setXYZ(i,point.x,point.y,point.z);
    if(!normal)continue;
    if(source.isSkinnedMesh&&indices&&weights) {
      skin.elements.fill(0);
      for(let j=0;j<4;j++) {
        const weight=weights.getComponent(i,j);if(!weight)continue;
        bone.fromArray(source.skeleton.boneMatrices,indices.getComponent(i,j)*16);
        for(let k=0;k<16;k++)skin.elements[k]+=bone.elements[k]*weight;
      }
      posed.copy(transform).multiply(source.bindMatrixInverse).multiply(skin).multiply(source.bindMatrix);
      normalMatrix.getNormalMatrix(posed);
    }else normalMatrix.getNormalMatrix(transform);
    direction.fromBufferAttribute(source.geometry.attributes.normal,i).applyNormalMatrix(normalMatrix);
    normal.setXYZ(i,direction.x,direction.y,direction.z);
  }
  geometry.deleteAttribute('skinIndex');geometry.deleteAttribute('skinWeight');geometry.deleteAttribute('tangent');
  geometry.morphAttributes={};geometry.computeBoundingBox();geometry.computeBoundingSphere();
  return geometry;
}

function copyMaterial(source) {
  const copy=source.clone();copy.onBeforeCompile=source.onBeforeCompile;
  copy.onBeforeRender=source.onBeforeRender;copy.customProgramCacheKey=source.customProgramCacheKey;return copy;
}

// Corpse contacts are one-way: they receive a shove, but cannot block the
// predicted character controller differently from the authoritative server.
export function pushFallenParts(items,players,dt) {
  const gain=1-Math.exp(-60*Math.max(0,Math.min(.1,dt)));
  for(const player of players) {
    const velocity=player.velocity;
    if(player.dead||!velocity||Math.hypot(velocity.x,velocity.z)<.1)continue;
    const p=player.body.translation();
    for(const {body,collider} of items) {
      const at=body.translation(),dx=at.x-p.x,dz=at.z-p.z,d=Math.hypot(dx,dz);
      if(d>5||at.y<p.y-3||at.y>p.y+8)continue;
      const contact=collider.contactCollider(player.collider,.12);if(!contact)continue;
      const speed=Math.hypot(velocity.x,velocity.z),nx=d>.01?dx/d:velocity.x/speed,nz=d>.01?dz/d:velocity.z/speed;
      const toward=velocity.x*nx+velocity.z*nz;if(toward<=0)continue;
      const v=body.linvel(),change=Math.max(0,Math.min(20,toward+2)-v.x*nx-v.z*nz)*gain,mass=body.mass();
      if(change>0)body.applyImpulseAtPoint({x:nx*change*mass,y:Math.min(.8,change*.08)*mass,z:nz*change*mass},contact.point1,true);
    }
  }
}

export function createAvatarBreakup({scene,physics,actor,p,q,v=[0,0,0],impulse=[0,0,0]}) {
  const R=physics.R,world=physics.world,items=[];
  if(p)actor.root.position.fromArray(p);if(q)actor.root.quaternion.fromArray(q);
  // updateMatrixWorld also refreshes SkinnedMesh.bindMatrixInverse.
  actor.root.updateWorldMatrix(true,false);actor.root.updateMatrixWorld(true);
  actor.model.traverse(object=>{if(object.isSkinnedMesh)object.skeleton.update();});
  let index=0;
  for(const [name,boneName] of Object.entries(joints)) {
    const source=actor.parts[name];if(!source)continue;
    const bone=actor.model.getObjectByName(boneName)||source;
    const rotation=bone.getWorldQuaternion(new T.Quaternion());
    const frame=new T.Matrix4().makeRotationFromQuaternion(rotation),inverse=frame.clone().invert();
    const geometry=bakePosedGeometry(source,inverse),center=geometry.boundingBox.getCenter(new T.Vector3());
    geometry.translate(-center.x,-center.y,-center.z);
    center.applyMatrix4(frame);frame.setPosition(center);inverse.copy(frame).invert();
    const root=new T.Group();root.name='Fallen_'+name;root.userData.avatarCharacter=true;
    root.position.copy(center);root.quaternion.copy(rotation);
    const mesh=new T.Mesh(geometry,snapshotAvatarMaterial(source));mesh.name=source.name;mesh.castShadow=true;root.add(mesh);
    // Hats can be groups containing several meshes or their own skeleton.
    for(const child of bone.children) {
      if(!child.userData.avatarAccessory&&!child.userData.accessoryId&&!child.userData.creationId)continue;
      child.traverseVisible(object=>{
        if(!object.isMesh||object.userData.gameTool||object.userData.spawnShield)return;
        const material=Array.isArray(object.material)?object.material.map(copyMaterial):copyMaterial(object.material);
        const accessory=new T.Mesh(bakePosedGeometry(object,inverse),material);
        accessory.name=object.name;accessory.castShadow=true;accessory.renderOrder=object.renderOrder;root.add(accessory);
      });
    }
    const body=world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(center.x,center.y,center.z)
      .setRotation(rotation).setCcdEnabled(true).setLinearDamping(.35).setAngularDamping(.55));
    const size=geometry.boundingBox.getSize(new T.Vector3());
    const shape=R.ColliderDesc.convexHull(geometry.attributes.position.array)||
      R.ColliderDesc.cuboid(Math.max(.05,size.x/2),Math.max(.05,size.y/2),Math.max(.05,size.z/2));
    const collider=world.createCollider(shape.setCollisionGroups(0x00040005).setFriction(.6).setRestitution(.1),body);
    collider.userData={cosmetic:true};
    const angle=index++*Math.PI/3;
    // Let gravity collapse the joints. Keep actual momentum/explosion forces,
    // with only a small separation so touching limbs can settle independently.
    body.setLinvel({x:v[0]+impulse[0]+Math.cos(angle)*.8,y:v[1]+impulse[1],z:v[2]+impulse[2]+Math.sin(angle)*.8},true);
    body.setAngvel({x:Math.cos(angle)*1.2,y:Math.sin(angle)*.6,z:Math.sin(angle)*1.2},true);
    scene.add(root);items.push({name,root,body,collider});
  }
  return {
    items,
    update(dt=1/60){pushFallenParts(items,physics.players.values(),dt);for(const {root,body} of items){root.position.copy(body.translation());root.quaternion.copy(body.rotation());}},
    dispose(){for(const {root,body} of items){world.removeRigidBody(body);root.removeFromParent();root.traverse(object=>{
      if(!object.isMesh)return;object.geometry.dispose();for(const material of [].concat(object.material))material.dispose();
    });}items.length=0;}
  };
}
