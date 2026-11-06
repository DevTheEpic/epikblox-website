import fs from 'node:fs/promises';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
const root=new URL('../',import.meta.url),bytes=await fs.readFile(new URL('dist/src/Avatar-2008.glb',root));
const gltf=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),''),mixer=new T.AnimationMixer(gltf.scene);
const camera=new T.PerspectiveCamera(32,240/320,.1,100);camera.position.set(7,5.3,12);camera.lookAt(0,2.6,0);camera.updateMatrixWorld(true);
const view=new T.Vector3().subVectors(camera.position,new T.Vector3(0,2.6,0)).normalize(),sun=new T.Vector3(3,7,5).normalize();
function renderPose(clip,time){
 mixer.stopAllAction();const action=mixer.clipAction(clip);action.setLoop(T.LoopOnce,1);action.clampWhenFinished=true;action.reset().play();mixer.update(time);gltf.scene.updateMatrixWorld(true);
 const triangles=[];
 gltf.scene.traverse(object=>{
  if(!object.isMesh)return;object.skeleton?.update();
  const geometry=object.geometry,points=[],count=geometry.attributes.position.count;
  for(let i=0;i<count;i++){const v=new T.Vector3();object.getVertexPosition(i,v);points.push(v.applyMatrix4(object.matrixWorld));}
  const indices=geometry.index?Array.from(geometry.index.array):Array.from({length:count},(_,i)=>i),base=object.material.color;
  for(let i=0;i<indices.length;i+=3){
   const vertices=indices.slice(i,i+3).map(j=>points[j]),normal=new T.Vector3().crossVectors(new T.Vector3().subVectors(vertices[1],vertices[0]),new T.Vector3().subVectors(vertices[2],vertices[0])).normalize();
   if(normal.dot(view)<0)continue;
   const shade=.6+.4*Math.max(0,normal.dot(sun)),color=base.clone().multiplyScalar(shade).convertLinearToSRGB();
   triangles.push({z:vertices.reduce((n,v)=>n+v.clone().applyMatrix4(camera.matrixWorldInverse).z,0)/3,color:[color.r,color.g,color.b].map(v=>Math.round(v*255)),points:vertices.map(v=>{const p=v.clone().project(camera);return [(p.x+1)*120,(1-p.y)*160];})});
  }
 });
 triangles.sort((a,b)=>a.z-b.z);return triangles;
}
const poses=[];
for(const [name,label] of [['Idle','Idle'],['Walk','Run'],['Climb','Climb'],['Jump','Jump'],['Fall','Fall']]){
 const clip=gltf.animations.find(c=>c.name===name);for(const phase of [0,.25,.5,.75])poses.push({label,phase,triangles:renderPose(clip,phase*clip.duration)});
}
const run=gltf.animations.find(c=>c.name==='Walk'),frames=Array.from({length:24},(_,i)=>renderPose(run,i*run.duration/24));
await fs.mkdir(new URL('qa/animation67/',root),{recursive:true});await fs.writeFile(new URL('qa/animation67/poses.json',root),JSON.stringify({poses,frames,frameMilliseconds:run.duration/24*1000}));
console.log(JSON.stringify({poses:poses.length,frames:frames.length,actualRig:true}));
