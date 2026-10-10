import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import R from '@dimforge/rapier3d-compat';
import {Physics} from '../epikblox-blank/public/physics.js';
import {createAvatarBreakup} from '../epikblox-blank/public/avatar-breakup.js';
import {createAvatarSurfaces,setAvatarFace} from '../epikblox-blank/public/avatar-surfaces.js';
import {installCharacterShadows} from '../epikblox-blank/public/character-shadows.js';
await R.init();

async function avatar(t) {
  t.mock.method(T.ImageLoader.prototype,'loadAsync',async()=>({width:201,height:2048}));
  t.mock.method(T.TextureLoader.prototype,'loadAsync',async()=>new T.Texture({width:256,height:256}));
  const previous=globalThis.document;globalThis.document={createElement:()=>({getContext:()=>({drawImage(){}})})};
  t.after(()=>{globalThis.document=previous;});
  const bytes=await readFile(new URL('../src/Avatar-2008.glb',import.meta.url));
  const gltf=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
  const root=new T.Group(),model=gltf.scene,parts={};root.add(model);
  model.traverse(p=>{if(p.isMesh){parts[p.name.toLowerCase().replace(/[^a-z]/g,'')]=p;p.material=new T.MeshPhongMaterial({color:0xffcc00});}});
  let box=new T.Box3().setFromObject(model);model.scale.multiplyScalar(6/box.getSize(new T.Vector3()).y);box.setFromObject(model);
  const center=box.getCenter(new T.Vector3());model.position.sub(new T.Vector3(center.x,box.min.y,center.z));root.updateMatrixWorld(true);
  (await createAvatarSurfaces())(model,parts);await setAvatarFace(parts,'Frown');
  const hat=new T.Group();hat.userData.avatarAccessory=true;const nested=new T.Group();hat.add(nested);
  for(let i=0;i<2;i++){const m=new T.Mesh(new T.BoxGeometry(.1,.1,.1),new T.MeshPhongMaterial({color:0x22ff33}));m.position.x=i*.12;nested.add(m);}
  model.getObjectByName('Neck').add(hat);
  const mixer=new T.AnimationMixer(model);mixer.clipAction(gltf.animations.find(c=>c.name==='Walk')).play();mixer.update(.3);
  return {root,model,parts,mixer};
}

test('breakup freezes the actual animated avatar, attached artwork and grouped hats without flattening normals',async t=>{
  const actor=await avatar(t),scene=new T.Scene();scene.add(actor.root);installCharacterShadows(scene,actor.root);
  const physics=new Physics(R,{spawns:[[0,10,0]],parts:[]});
  const breakup=createAvatarBreakup({scene,physics,actor,p:[4,8,-2],q:new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),.7).toArray()});
  t.after(()=>{breakup.dispose();physics.dispose();});
  assert.equal(breakup.items.length,6);
  for(const {name,root,collider} of breakup.items) {
    const mesh=root.children[0],source=actor.parts[name];root.updateMatrixWorld(true);
    assert.equal(mesh.isSkinnedMesh,undefined);assert.equal(mesh.geometry.attributes.skinIndex,undefined);
    assert.equal(mesh.geometry.attributes.position.count,source.geometry.attributes.position.count);
    assert.equal(collider.shapeType(),R.ShapeType.ConvexPolyhedron);
    assert.deepEqual(mesh.geometry.attributes.epikBodyPosition.array,source.geometry.attributes.epikBodyPosition.array);
    assert.deepEqual(mesh.geometry.attributes.epikBodyNormal.array,source.geometry.attributes.epikBodyNormal.array);
    assert.equal(mesh.castShadow,true);assert.equal(mesh.receiveShadow,false);
    for(let i=0;i<mesh.geometry.attributes.position.count;i++) {
      const a=new T.Vector3().fromBufferAttribute(mesh.geometry.attributes.position,i).applyMatrix4(root.matrixWorld);
      const b=source.getVertexPosition(i,new T.Vector3()).applyMatrix4(source.matrixWorld);
      assert.ok(a.distanceTo(b)<.00002,`${name} vertex ${i}: ${a.distanceTo(b)}`);
      const n=new T.Vector3().fromBufferAttribute(mesh.geometry.attributes.normal,i);assert.ok(Math.abs(n.length()-1)<.0001);
    }
    source.material.color.set(0x0000ff);assert.equal(mesh.material.color.getHex(),0xffcc00);
  }
  const head=breakup.items.find(i=>i.name==='head').root;assert.equal(head.children.length,3,'grouped accessory meshes stay attached to the physical head');
  const shader=()=>({uniforms:{},vertexShader:T.ShaderLib.phong.vertexShader,fragmentShader:T.ShaderLib.phong.fragmentShader});
  const before=shader();head.children[0].material.onBeforeCompile(before,{});
  await setAvatarFace(actor.parts,'Smile');
  const after=shader();head.children[0].material.onBeforeCompile(after,{});
  assert.equal(before.uniforms.epikFace.value,after.uniforms.epikFace.value,'respawning face changes cannot repaint the fallen head');
  const live=shader();actor.parts.head.material.onBeforeCompile(live,{});assert.notEqual(after.uniforms.epikFace.value,live.uniforms.epikFace.value);
  const positions=head.children[0].geometry.attributes.position.array.slice();actor.mixer.update(.3);
  assert.deepEqual(head.children[0].geometry.attributes.position.array,positions,'fallen meshes are independent of animation');
});

test('all six real parts fall, rotate and collide with the map, while the dead player cannot move',async t=>{
  const actor=await avatar(t),scene=new T.Scene();scene.add(actor.root);
  const physics=new Physics(R,{spawns:[[0,8,0]],parts:[{p:[0,-1,0],s:[200,2,200],q:[0,0,0,1],shape:1,solid:true,anchored:true}]});
  const player=physics.add('local');physics.setDead(player,true);
  const breakup=createAvatarBreakup({scene,physics,actor,p:[0,8,0],q:[0,0,0,1],v:[2,0,0]});
  const initial=breakup.items.map(i=>i.body.translation().y),position=player.body.translation();
  const rotations=breakup.items.map(i=>i.root.quaternion.clone()),turns=initial.map(()=>0);
  try {
    for(let n=0;n<240;n++){physics.input(player,{x:1,z:1,j:true,u:true});physics.step();breakup.update();
      for(const [i,item] of breakup.items.entries())turns[i]=Math.max(turns[i],rotations[i].angleTo(item.root.quaternion));
    }
    assert.deepEqual(player.body.translation(),position,'dead character controller stays disabled');
    for(const [i,{root,body}] of breakup.items.entries()) {
      assert.ok(body.translation().y<initial[i]-3,'gravity lowers each body part');
      const box=new T.Box3().setFromObject(root,true);assert.ok(box.min.y>-.15,`${root.name} penetrated floor: ${box.min.y}`);
      assert.ok(turns[i]>.1,`${root.name} must rotate under physics`);
    }
    breakup.dispose();assert.equal(scene.children.length,1);assert.equal(physics.world.bodies.len(),1);
    physics.place(player,[0,.1,0]);physics.input(player,{x:1});for(let i=0;i<30;i++)physics.step();assert.ok(player.body.translation().x>5,'respawn restores walking');
  }finally{breakup.dispose();physics.dispose();}
});

test('walking into fallen parts pushes and rolls them without displacing the live character',async t=>{
 const actor=await avatar(t),scene=new T.Scene();scene.add(actor.root);
 const map={spawns:[[-8,.04,0]],parts:[{p:[0,-1,0],s:[200,2,200],q:[0,0,0,1],shape:1,solid:true,anchored:true}]};
 const physics=new Physics(R,map),reference=new Physics(R,structuredClone(map)),walker=physics.add('walker'),control=reference.add('walker');
 const breakup=createAvatarBreakup({scene,physics,actor,p:[0,.04,0],q:[0,0,0,1]});
 try{
  for(let i=0;i<120;i++){physics.step();reference.step();breakup.update();}
  const before=breakup.items.map(i=>i.body.translation());let maxError=0;
  for(let i=0;i<60;i++){physics.input(walker,{x:1,z:0});reference.input(control,{x:1,z:0});physics.step();reference.step();breakup.update(1/60);const a=walker.body.translation(),b=control.body.translation();maxError=Math.max(maxError,Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z));}
  assert.ok(maxError<.001,'corpse contacts cannot pull the character back');
  assert.ok(breakup.items.some((item,i)=>item.body.translation().x-before[i].x>2),'walking must shove at least one real limb forward '+JSON.stringify(breakup.items.map((item,i)=>({name:item.name,before:before[i],after:item.body.translation(),velocity:item.body.linvel()}))));
 }finally{breakup.dispose();physics.dispose();reference.dispose();}
});
