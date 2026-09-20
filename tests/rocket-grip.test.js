import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {TOOL_GRIPS} from '../epikblox-blank/public/weapon-grips.js';
import {TOOL_GRIPS as SERVER_GRIPS} from '../multiplayer-server/weapon-grips.js';
test('rocket grip sits in the animated hand, barrel points forward, and server muzzle matches',async()=>{
 const bytes=await readFile(new URL('../src/Avatar-2008.glb',import.meta.url));const avatar=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');const model=avatar.scene;
 model.updateMatrixWorld(true);let bounds=new T.Box3().setFromObject(model);model.scale.multiplyScalar(6/bounds.getSize(new T.Vector3()).y);bounds.setFromObject(model);const center=bounds.getCenter(new T.Vector3());model.position.sub(new T.Vector3(center.x,bounds.min.y,center.z));
 const mixer=new T.AnimationMixer(model);mixer.clipAction(avatar.animations.find(c=>c.name==='ToolHold')).play();mixer.update(.2);model.updateMatrixWorld(true);model.traverse(o=>o.skeleton?.update());
 const grip=TOOL_GRIPS[0],tool=new T.Object3D();tool.position.fromArray(grip.position);tool.quaternion.fromArray(grip.rotation);tool.scale.setScalar(grip.scale);model.getObjectByName('RightShoulder').add(tool);model.updateMatrixWorld(true);
 const hand=new T.Box3().setFromObject(model.getObjectByName('Right_Arm'),true).expandByScalar(.02);assert(hand.containsPoint(tool.localToWorld(new T.Vector3(1,0,-.48))));
 const forward=new T.Vector3(1,0,0).transformDirection(tool.matrixWorld),up=new T.Vector3(0,0,1).transformDirection(tool.matrixWorld);assert(forward.z>.999);assert(up.y>.999);
 assert(tool.localToWorld(new T.Vector3().fromArray(grip.muzzle)).distanceTo(new T.Vector3().fromArray(SERVER_GRIPS[0].origin))<.001);assert.deepEqual(grip,SERVER_GRIPS[0]);
});
