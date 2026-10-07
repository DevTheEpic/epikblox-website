import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {accessoryAnchors,measureBodyPart,fitCreationAccessory,clearCreationAccessories} from '../epikblox-blank/public/accessory-anchors.js';
import {cleanAccessoryFit} from '../epikblox-blank/public/accessory-fit.js';
import {inspectAccessoryFile} from '../epikblox-blank/public/accessory-file.js';
test('real animated avatar keeps its scale and accessory offsets when other items are added',async()=>{
 const bytes=await readFile(new URL('../src/Avatar-2008.glb',import.meta.url));const gltf=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
 const model=gltf.scene,parts={};model.traverse(p=>{if(p.isMesh)parts[p.name.toLowerCase().replace(/[^a-z]/g,'')]=p;});
 const root=new T.Group();root.add(model);root.position.set(50,2,-30);root.rotation.y=.7;root.scale.setScalar(2);root.updateMatrixWorld(true);
 const originalScale=model.scale.clone(),head=measureBodyPart(parts.head,model).clone(),anchors=accessoryAnchors(model,parts);
 const hat=new T.Mesh(new T.BoxGeometry(2,1,2),new T.MeshBasicMaterial());hat.name='RightShoulder';
 const first=fitCreationAccessory(model,parts,hat,{id:'hat1',attach:'head'}),position=first.position.clone(),scale=first.scale.clone();
 fitCreationAccessory(model,parts,hat,{id:'hat2',attach:'head',fit:{scale:[4,4,4],position:[0,2,0]}});
 assert.deepEqual(measureBodyPart(parts.head,model),head);assert.deepEqual(model.scale,originalScale);
 const mixer=new T.AnimationMixer(model);mixer.clipAction(gltf.animations.find(c=>c.name==='Walk')).play();mixer.update(.2);root.updateMatrixWorld(true);
 const third=fitCreationAccessory(model,parts,hat,{id:'hat3',attach:'head'});assert.ok(third.position.distanceTo(position)<1e-8);assert.ok(third.scale.distanceTo(scale)<1e-8);
 assert.equal(model.getObjectByName('RightShoulder'),anchors.rightarm.bone);assert.equal(first.children[0].userData.avatarAccessory,true);clearCreationAccessories(model);assert.equal(anchors.head.bone.children.filter(o=>o.userData.creationId).length,0);assert.deepEqual(model.scale,originalScale);
});
test('fit validation refuses extreme transforms and unsupported fields',()=>{
 assert.equal(cleanAccessoryFit({scale:[0,1,1]}),null);assert.equal(cleanAccessoryFit({position:[Infinity,0,0]}),null);assert.equal(cleanAccessoryFit({scale:[1,1,8]}),null);assert.equal(cleanAccessoryFit({unknown:1}),null);assert.deepEqual(cleanAccessoryFit().scale,[1,1,1]);
});
test('model validation rejects truncated GLBs',()=>{assert.throws(()=>inspectAccessoryFile(new Uint8Array(24)),/complete/);});

test('real first-person weapons preserve their animated grip while the avatar is hidden',async()=>{
 const {TOOL_GRIPS}=await import('../epikblox-blank/public/weapon-grips.js');const {createFirstPersonToolView}=await import('../epikblox-blank/public/first-person-tools.js');
 const load=async path=>{const bytes=await readFile(new URL(path,import.meta.url));return new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');};
 const gltf=await load('../src/Avatar-2008.glb'),model=gltf.scene,root=new T.Group(),parts={};root.add(model);model.traverse(p=>{if(p.isMesh)parts[p.name.toLowerCase().replace(/[^a-z]/g,'')]=p;});root.updateMatrixWorld(true);const box=new T.Box3().setFromObject(model);model.scale.multiplyScalar(6/box.getSize(new T.Vector3()).y);box.setFromObject(model);const center=box.getCenter(new T.Vector3());model.position.sub(new T.Vector3(center.x,box.min.y,center.z));root.updateMatrixWorld(true);const headPoint=new T.Box3().setFromObject(parts.head).getCenter(new T.Vector3());const mixer=new T.AnimationMixer(model);mixer.clipAction(gltf.animations.find(c=>c.name==='ToolHold')).play();mixer.update(.1);
 const actor={root,model,parts,headPoint},view=createFirstPersonToolView(new T.PerspectiveCamera(65,16/9));
 for(const [i,name] of ['rocketlauncher','sword','slingshot'].entries()){
  actor.tool?.removeFromParent();const weapon=(await load('../epikblox-blank/public/assets/2008/'+name+'.glb')).scene.children[0],grip=TOOL_GRIPS[i];weapon.position.fromArray(grip.position);weapon.quaternion.fromArray(grip.rotation);weapon.scale.setScalar(grip.scale);weapon.userData.gameTool=true;model.getObjectByName('RightShoulder').add(weapon);actor.tool=weapon;view.update(actor,true);
  actor.root.visible=false;view.update(actor,true);
  view.render({autoClear:true,clearDepth(){},render(scene,camera){
   scene.updateMatrixWorld(true);const holder=scene.getObjectByName('FirstPersonTools'),sources=[];weapon.traverse(node=>{if(node.isMesh)sources.push(node);});
   assert.equal(holder.children.length,sources.length,'only the tool is rendered');
   for(const [index,mesh] of holder.children.entries()){
    assert.equal(mesh.visible,true,name+' stays visible when its avatar root is hidden');
    assert.deepEqual(mesh.matrix.elements,sources[index].matrixWorld.elements,'the overlay preserves the actual grip and size');
    assert.equal(mesh.geometry,sources[index].geometry);
   }
  }});
  actor.root.visible=true;mixer.update(.1);view.update(actor,true);

 }
 view.dispose();
});

test('centering a preview before its first render does not place hats at the chest',async()=>{
 const bytes=await readFile(new URL('../src/Avatar-2008.glb',import.meta.url)),{scene:model}=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
 const parts={};model.traverse(p=>{if(p.isMesh)parts[p.name.toLowerCase().replace(/[^a-z]/g,'')]=p;});
 const box=new T.Box3().setFromObject(model);model.scale.multiplyScalar(6/box.getSize(new T.Vector3()).y);model.position.sub(box.setFromObject(model).getCenter(new T.Vector3()));
 const scene=new T.Scene();scene.add(model);model.updateWorldMatrix(true,true);
 const hat=fitCreationAccessory(model,parts,new T.Mesh(new T.BoxGeometry(1,.2,1),new T.MeshBasicMaterial()),{id:'preview-hat',attach:'head'});
 scene.updateMatrixWorld(true);parts.head.skeleton.update();const head=new T.Box3(),vertex=new T.Vector3();for(let i=0;i<parts.head.geometry.attributes.position.count;i++)head.expandByPoint(parts.head.getVertexPosition(i,vertex).applyMatrix4(parts.head.matrixWorld));
 const actual=new T.Box3().setFromObject(hat),expectedBottom=head.max.y-head.getSize(new T.Vector3()).y*.2;
 assert.ok(Math.abs(actual.min.y-expectedBottom)<1e-6,'the hat rests on the head after the renderer refreshes the skin transforms');
});
