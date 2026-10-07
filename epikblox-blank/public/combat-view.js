import * as T from 'three';
import {TOOL_GRIPS} from './weapon-grips.js?v=4';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

export async function createCombatView({scene,physics,listener,getActor,environment}) {
  const allowedTools=new Set(physics.map.tools||[1,2,3,4]);
  const loader=new GLTFLoader(),textures=new T.TextureLoader();
  const configs=[['rocketlauncher','rocketlaunchertex.png',.75],['sword','SwordTexture.png',1],['slingshot','SlingshotTexture.png',.5]];
  const weaponsReady=Promise.all(configs.map(async ([name,file,scale],index)=>{
    if(!allowedTools.has(index+1))return new T.Group();
    const [gltf,map]=await Promise.all([loader.loadAsync('/assets/2008/'+name+'.glb'),textures.loadAsync('/assets/2008/'+file)]);
    map.colorSpace=T.SRGBColorSpace;
    const mesh=gltf.scene.children[0];
    mesh.material=new T.MeshPhongMaterial({map,shininess:28,specular:0x777777});
    mesh.scale.setScalar(scale);mesh.castShadow=true;mesh.receiveShadow=true;
    return mesh;
  }));
  const ballReady=fetch('/assets/2008/superball.json').then(response=>{
    if(!response.ok)throw new Error('Superball model could not load.');
    return response.json();
  });
  const [weapons,superballModel]=await Promise.all([weaponsReady,ballReady]);
  const ballGeometry=new T.SphereGeometry(superballModel.size[0]/2,24,16);
  const ballMaterial=new T.MeshPhongMaterial({color:superballModel.color,shininess:35,specular:0x777777,
    envMap:environment,reflectivity:superballModel.reflectance});
  const ball=new T.Mesh(ballGeometry,ballMaterial);ball.name=superballModel.name;ball.castShadow=true;ball.receiveShadow=true;weapons.push(ball);
  weapons.push(...await Promise.all([['timebomb','bombtex.png'],['PaintballGun','PaintballGunTex128.png'],['trowel','TrowelTexture.png']].map(async([name,file],index)=>{
    if(!allowedTools.has(index+5))return new T.Group();
    const [data,map]=await Promise.all([
      fetch('/assets/2008/'+name+'.json').then(response=>{if(!response.ok)throw new Error('Could not load '+name);return response.json();}),
      textures.loadAsync('/assets/2008/'+file)
    ]);
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(data.positions,3));
    geometry.setAttribute('normal',new T.Float32BufferAttribute(data.normals,3));
    geometry.setAttribute('uv',new T.Float32BufferAttribute(data.uv,2));
    map.colorSpace=T.SRGBColorSpace;
    const mesh=new T.Mesh(geometry,new T.MeshPhongMaterial({map,shininess:28}));mesh.castShadow=true;return mesh;
  })));
  // HopperBins are cursor tools in the original engine: they have no held Handle.
  for(let i=0;i<3;i++)weapons.push(new T.Group());
  const ballMaterials=new Map();
  function ballColor(color){if(!ballMaterials.has(color)){const m=ballMaterial.clone();m.color.set(color);ballMaterials.set(color,m);}return ballMaterials.get(color);}
  const sounds={};
  const audioFiles={rocket:'RocketWhoosh.wav',explosion:'collide.wav',pellet:'SlingshotFire.wav',boing:superballModel.sound,slash:'swordslash.wav',lunge:'swordlunge.wav',equip:'unsheath.wav',death:'uuhhh.wav',paint:'paintball.wav',build:'bass.wav',tick:'clickfast.wav',moon:'Rocket-shot.wav'};
  const soundSlots={rocket:[1],explosion:[1,5],pellet:[3],boing:[4],slash:[2],lunge:[2],equip:[2],paint:[6],build:[7],tick:[5]};
  Promise.allSettled(Object.entries(audioFiles).filter(([key])=>key==='death'||key==='moon'&&physics.map.gameId==='moon-falling'||soundSlots[key]?.some(slot=>allowedTools.has(slot))).map(async ([key,file])=>{
    const response=await fetch('/assets/2008/'+file);if(!response.ok)return;
    sounds[key]=await listener.context.decodeAudioData(await response.arrayBuffer());
  }));
  const audio=new Set(),projectiles=new Map(),flashes=[],corpses=[],splats=[];
  const rocketGeometry=new T.BoxGeometry(1,1,4),pelletGeometry=new T.SphereGeometry(1,16,12);
  const rocketMaterial=new T.MeshPhongMaterial({color:0x0d69ff,shininess:20});
  const pelletMaterial=new T.MeshPhongMaterial({color:0xa3a2a5,shininess:12});
  const explosionGeometry=new T.SphereGeometry(1,12,8);
  const explosionMaterial=new T.MeshBasicMaterial({color:0xffa000,transparent:true,opacity:.7,depthWrite:false});
  const forward=new T.Vector3(0,0,1);

  function sound(name,p,loop=false) {
    if(!sounds[name]||listener.context.state!=='running'||document.hidden||audio.size>=24)return;
    const source=new T.PositionalAudio(listener);source.setBuffer(sounds[name]);
    source.setRefDistance(name==='explosion'?35:24).setMaxDistance(180).setRolloffFactor(1);
    source.setVolume(name==='pellet'?1.3:name==='boing'?1:name==='explosion'?.9:.7);source.setLoop(loop);source.position.fromArray(p);scene.add(source);audio.add(source);
    source.onEnded=()=>{source.isPlaying=false;source.removeFromParent();source.disconnect();audio.delete(source);};source.play();return source;
  }

  function equip(actor,slot) {
    if(!actor||actor.toolSlot===slot)return;
    actor.tool?.removeFromParent();actor.tool=null;actor.toolSlot=slot;
    if(!slot||actor.dead)return;
    const tool=weapons[slot-1]?.clone();if(!tool)return;
    const bone=actor.model.getObjectByName('RightShoulder');if(!bone)return;
    const grip=TOOL_GRIPS[slot-1];
    tool.position.fromArray(grip.position);
    tool.quaternion.fromArray(grip.rotation);
    tool.scale.setScalar(grip.scale);
    tool.userData.muzzle=grip.muzzle;
    tool.userData.gameTool=true;bone.add(tool);actor.tool=tool;
  }

  function projectile(data,instant=false) {
    let item=projectiles.get(data.id);
    if(!item) {
      const rocket=data.kind==='rocket',superball=['superball','bomb','paintball'].includes(data.kind);
      const mesh=new T.Mesh(rocket?rocketGeometry:superball?ballGeometry:pelletGeometry,rocket?rocketMaterial:superball?ballColor(data.color||superballModel.color):pelletMaterial);
      mesh.receiveShadow=true;scene.add(mesh);
      if(data.kind==='paintball')mesh.scale.setScalar(.5);
      item={mesh,p:new T.Vector3().fromArray(data.p),v:new T.Vector3().fromArray(data.v),kind:data.kind,age:0};projectiles.set(data.id,item);
      if(rocket)item.audio=sound('rocket',data.p,true);
    }
    item.p.fromArray(data.p);item.v.fromArray(data.v);item.age=0;
    if(data.color)item.mesh.material=ballColor(data.color);
    if(instant||item.mesh.position.distanceTo(item.p)>15)item.mesh.position.copy(item.p);
  }
  function removeProjectile(id){const item=projectiles.get(id);if(!item)return;item.mesh.removeFromParent();if(item.audio){if(item.audio.isPlaying)item.audio.stop();item.audio.removeFromParent();item.audio.disconnect();audio.delete(item.audio);}projectiles.delete(id);}

  function corpse(actor,data) {
    if(!actor)return;
    actor.root.position.fromArray(data.p);actor.root.quaternion.fromArray(data.q);actor.root.updateWorldMatrix(true,true);
    actor.model.traverse(m=>{if(m.isSkinnedMesh)m.skeleton.update();});
    const R=physics.R,world=physics.world;
    const items=[];
    const jointNames={head:'Neck',torso:'TorsoJoint',rightarm:'RightShoulder',leftarm:'LeftShoulder',rightleg:'RightHip',leftleg:'LeftHip'};
    const vertex=new T.Vector3();
    let index=0;
    for(const [name,source] of Object.entries(actor.parts)) {
      const g=source.geometry.clone(),positions=g.getAttribute('position');
      for(let i=0;i<positions.count;i++){source.getVertexPosition(i,vertex);vertex.applyMatrix4(source.matrixWorld);positions.setXYZ(i,vertex.x,vertex.y,vertex.z);}
      g.computeBoundingBox();const center=g.boundingBox.getCenter(new T.Vector3()),size=g.boundingBox.getSize(new T.Vector3());
      g.translate(-center.x,-center.y,-center.z);g.computeVertexNormals();g.deleteAttribute('skinIndex');g.deleteAttribute('skinWeight');
      const root=new T.Group(),mesh=new T.Mesh(g,source.material);mesh.castShadow=true;mesh.receiveShadow=true;root.add(mesh);
      const bone=actor.model.getObjectByName(jointNames[name]);
      for(const child of bone?.children||[]) {
        if(!child.isMesh||!child.visible||child.userData.gameTool||child.userData.spawnShield)continue;
        const decal=child.clone();decal.geometry=child.geometry.clone().applyMatrix4(child.matrixWorld).translate(-center.x,-center.y,-center.z);
        decal.position.set(0,0,0);decal.quaternion.identity();decal.scale.setScalar(1);root.add(decal);
      }
      scene.add(root);root.position.copy(center);
      const body=world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(center.x,center.y,center.z)
        .setCcdEnabled(true).setLinearDamping(.35).setAngularDamping(.55));
      const collider=world.createCollider(R.ColliderDesc.cuboid(Math.max(.1,size.x/2),Math.max(.1,size.y/2),Math.max(.1,size.z/2))
        .setCollisionGroups(0x00040001).setFriction(.6).setRestitution(.15),body);
      collider.userData={cosmetic:true};
      const angle=index++*Math.PI/3,impulse=data.impulse||[0,0,0];
      body.setLinvel({x:impulse[0]+Math.cos(angle)*6,y:impulse[1]+8,z:impulse[2]+Math.sin(angle)*6},true);
      body.setAngvel({x:2+Math.cos(angle)*2,y:Math.sin(angle)*2,z:2},true);
      items.push({root,body});
    }
    corpses.push({items,age:0});
    while(corpses.length>12)removeCorpse(corpses.shift());
  }
  function removeCorpse(c){for(const {root,body} of c.items){physics.world.removeRigidBody(body);root.removeFromParent();root.traverse(m=>{if(m.isMesh)m.geometry.dispose();});}}

  return {
    equip,
    preview(){
      const group=new T.Group();
      for(const weapon of weapons)group.add(weapon.clone());
      group.add(new T.Mesh(rocketGeometry,rocketMaterial),new T.Mesh(pelletGeometry,pelletMaterial),new T.Mesh(explosionGeometry,explosionMaterial));
      group.traverse(object=>{object.frustumCulled=false;});return group;
    },
    muzzle(actor,target=new T.Vector3()){
      if(!actor?.tool)return null;
      actor.root.updateWorldMatrix(true,true);
      return actor.tool.localToWorld(target.fromArray(actor.tool.userData.muzzle));
    },
    states(states){for(const p of states||[])projectile(p);},
    message(data){
      const actor=getActor(data.id);
      if(data.op==='equip'){equip(actor,data.slot);if(data.slot===2)sound('equip',data.p);}
      else if(data.op==='projectile'){projectile(data.projectile,true);if(data.projectile.kind==='pellet')sound('pellet',data.projectile.p);else if(data.projectile.kind==='superball')sound('boing',data.projectile.p);else if(data.projectile.kind==='paintball')sound('paint',data.projectile.p);}
      else if(data.op==='build')sound('build',data.p);
      else if(data.op==='moon-impact')sound('moon',data.p);
      else if(data.op==='bomb-tick'){projectile(data.projectile,true);sound('tick',data.projectile.p);}
      else if(data.op==='paint-splat'){
        for(let i=0;i<3;i++) {
          const mesh=new T.Mesh(new T.BoxGeometry(1,.4,1),new T.MeshPhongMaterial({color:data.color}));
          mesh.position.fromArray(data.p).add(new T.Vector3(Math.random()*2-1,Math.random(),Math.random()*2-1));
          scene.add(mesh);splats.push({mesh,age:0});
        }
        while(splats.length>120){const old=splats.shift();old.mesh.removeFromParent();old.mesh.geometry.dispose();old.mesh.material.dispose();}
      }
      else if(data.op==='bounce'){projectile(data.projectile,true);if(data.sound==='boing')sound('boing',data.projectile.p);}
      else if(data.op==='remove-projectile')removeProjectile(data.id);
      else if(data.op==='sword'){actor?.swing?.(data.lunge?'ToolLunge':'ToolSlash',data.attack);sound(data.lunge?'lunge':'slash',data.p);}
      else if(data.op==='death'){corpse(actor,data);sound('death',data.p);}
      else if(data.op==='explosion'){
        removeProjectile(data.projectile);sound('explosion',data.p);
        const material=explosionMaterial.clone();
        const mesh=new T.Mesh(explosionGeometry,material);mesh.position.fromArray(data.p);scene.add(mesh);flashes.push({mesh,age:0,radius:data.radius});
      }
    },
    update(dt){
      for(const [id,item] of projectiles){item.age+=dt;if(item.age>8){removeProjectile(id);continue;}if(item.kind!=='rocket')item.v.y-=(item.kind==='paintball'?106.2:196.2)*dt;item.p.addScaledVector(item.v,dt);item.mesh.position.copy(item.p);if(item.audio)item.audio.position.copy(item.p);if(item.v.lengthSq()>.001)item.mesh.quaternion.setFromUnitVectors(forward,item.v.clone().normalize());}
      for(let i=splats.length-1;i>=0;i--){const s=splats[i];s.age+=dt;if(s.age>24){s.mesh.removeFromParent();s.mesh.geometry.dispose();s.mesh.material.dispose();splats.splice(i,1);}}
      for(let i=flashes.length-1;i>=0;i--){const f=flashes[i];f.age+=dt;f.mesh.scale.setScalar(Math.max(.1,f.radius*Math.min(1,f.age/.18)));f.mesh.material.opacity=.7*Math.max(0,1-f.age/.4);if(f.age>.4){f.mesh.removeFromParent();f.mesh.material.dispose();flashes.splice(i,1);}}
      for(let i=corpses.length-1;i>=0;i--){const c=corpses[i];c.age+=dt;if(c.age>5){removeCorpse(c);corpses.splice(i,1);continue;}for(const {root,body} of c.items){root.position.copy(body.translation());root.quaternion.copy(body.rotation());}}
    },
    reset(){for(const id of projectiles.keys())removeProjectile(id);for(const c of corpses)removeCorpse(c);corpses.length=0;for(const s of splats){s.mesh.removeFromParent();s.mesh.geometry.dispose();s.mesh.material.dispose();}splats.length=0;}
  };
}
