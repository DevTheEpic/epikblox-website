import fs from 'node:fs/promises';
import {Matrix4,Vector3,Quaternion} from 'three';
import {encodeGLB} from './modern-r6-movement.mjs';
import {clothingMapper} from './r15-clothing-uv.mjs';
const root=new URL('../',import.meta.url),read=async f=>JSON.parse(await fs.readFile(new URL('reference/r15-85/'+f,root),'utf8'));
const [rig,meshes,sequences,assets]=await Promise.all(['rig.json','meshes.json','keyframes.json','assets.json'].map(read));
const composites=JSON.parse(await fs.readFile(new URL('reference/health86/composite.json',root),'utf8'));
const clothing={Torso:clothingMapper(composites.R15CompositTorsoBase,388,264),Left:clothingMapper(composites.R15CompositLeftArmBase,264,284),Right:clothingMapper(composites.R15CompositRightArmBase,264,284)};
const front=new Matrix4().makeRotationY(Math.PI),inverseFront=front.clone().invert();
const cf=value=>{const r=value.rotation,p=value.position;return front.clone().multiply(new Matrix4().set(r[0],r[1],r[2],p[0],r[3],r[4],r[5],p[1],r[6],r[7],r[8],p[2],0,0,0,1)).multiply(inverseFront);};
const links=[['LowerTorso','HumanoidRootPart','Root','TorsoJoint'],['UpperTorso','LowerTorso','Waist','Waist'],['Head','UpperTorso','Neck','Neck'],['LeftUpperArm','UpperTorso','LeftShoulder','LeftShoulder'],['LeftLowerArm','LeftUpperArm','LeftElbow','LeftElbow'],['LeftHand','LeftLowerArm','LeftWrist','LeftWrist'],['RightUpperArm','UpperTorso','RightShoulder','RightShoulder'],['RightLowerArm','RightUpperArm','RightElbow','RightElbow'],['RightHand','RightLowerArm','RightWrist','RightWrist'],['LeftUpperLeg','LowerTorso','LeftHip','LeftHip'],['LeftLowerLeg','LeftUpperLeg','LeftKnee','LeftKnee'],['LeftFoot','LeftLowerLeg','LeftAnkle','LeftAnkle'],['RightUpperLeg','LowerTorso','RightHip','RightHip'],['RightLowerLeg','RightUpperLeg','RightKnee','RightKnee'],['RightFoot','RightLowerLeg','RightAnkle','RightAnkle']];
const json={asset:{version:'2.0',generator:'EpikBlox original 2017 R15 importer'},scene:0,scenes:[{nodes:[0]}],nodes:[{name:'R15Avatar',children:[1],extras:{rigType:'R15',originalBodyParts:15}},{name:'HumanoidRootPart',translation:[0,2.35,0],children:[]}],meshes:[],materials:[{name:'Skin',pbrMetallicRoughness:{baseColorFactor:[1,1,1,1],metallicFactor:0,roughnessFactor:.7}}],skins:[],animations:[],buffers:[{byteLength:0}],bufferViews:[],accessors:[]};
const chunks=[];let byteLength=0;
function add(values,type,componentType=5126){
 const components={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16}[type],size=componentType===5123?2:4,b=Buffer.alloc(Math.ceil(values.length*size/4)*4);
 values.forEach((v,i)=>componentType===5126?b.writeFloatLE(v,i*size):componentType===5123?b.writeUInt16LE(v,i*size):b.writeUInt32LE(v,i*size));
 const bufferView=json.bufferViews.push({buffer:0,byteOffset:byteLength,byteLength:values.length*size})-1;chunks.push(b);byteLength+=b.length;
 const accessor={bufferView,componentType,count:values.length/components,type};
 if(type==='SCALAR'||type==='VEC3'){accessor.min=Array.from({length:components},(_,a)=>Math.min(...values.filter((_,i)=>i%components===a)));accessor.max=Array.from({length:components},(_,a)=>Math.max(...values.filter((_,i)=>i%components===a)));}
 return json.accessors.push(accessor)-1;
}
const partNodes={HumanoidRootPart:1},jointNodes={},world={HumanoidRootPart:new Matrix4().makeTranslation(0,2.35,0)},c0s={};
const node=(name,m)=>{const p=new Vector3,q=new Quaternion,s=new Vector3;m.decompose(p,q,s);return {name,translation:p.toArray(),rotation:q.normalize().toArray(),children:[]};};
for(const [part,parent,attachment,joint]of links){
 const c0=cf(rig[parent].attachments[attachment+'RigAttachment']),c1=cf(rig[part].attachments[attachment+'RigAttachment']);c0s[part]=c0;
 const jointIndex=json.nodes.push(node(joint,c0))-1,partIndex=json.nodes.push(node(part+'Frame',c1.clone().invert()))-1;
 json.nodes[partNodes[parent]].children.push(jointIndex);json.nodes[jointIndex].children.push(partIndex);partNodes[part]=partIndex;jointNodes[part]=jointIndex;
 world[part]=world[parent].clone().multiply(c0).multiply(c1.clone().invert());
}
const names=links.map(l=>l[0]);json.skins.push({name:'OriginalR15',joints:names.map(n=>partNodes[n]),inverseBindMatrices:add(names.flatMap(n=>world[n].clone().invert().toArray()),'MAT4'),skeleton:1});
const groupName=p=>p==='Head'?'Head':p.includes('Torso')?'Torso':p.startsWith('Left')?p.includes('Arm')||p.includes('Hand')?'LeftArm':'LeftLeg':p.includes('Arm')||p.includes('Hand')?'RightArm':'RightLeg';
for(const name of ['Head','Torso','LeftArm','RightArm','LeftLeg','RightLeg']){
 const pos=[],norm=[],uv=[],cloth=[],joints=[],weights=[],indices=[],sourceParts=[];
 for(const part of names.filter(p=>groupName(p)===name)){
  const m=meshes[rig[part].mesh],offset=pos.length/3;sourceParts.push(part);
  const min=[0,1,2].map(a=>Math.min(...m.position.filter((_,i)=>i%3===a))),max=[0,1,2].map(a=>Math.max(...m.position.filter((_,i)=>i%3===a)));
  const scale=(part==='Head'?[1.236490011,1.241220236,1.236400604]:rig[part].size).map((x,a)=>x/(max[a]-min[a]));
  for(let i=0;i<m.position.length;i+=3){
   const p=new Vector3(...m.position.slice(i,i+3)).sub(new Vector3(...min.map((x,a)=>(x+max[a])/2))).multiply(new Vector3(...scale)).applyMatrix4(front).applyMatrix4(world[part]);
   pos.push(...p.toArray());norm.push(...new Vector3(...m.normal.slice(i,i+3)).applyMatrix4(front).normalize().toArray());uv.push(...m.uv.slice(i/3*2,i/3*2+2));joints.push(names.indexOf(part),0,0,0);weights.push(1,0,0,0);
   const map=part==='Head'?null:part.includes('Torso')?clothing.Torso:part.startsWith('Left')?clothing.Left:clothing.Right;
   cloth.push(...(map?map(...m.uv.slice(i/3*2,i/3*2+2)):[0,0,0]));
  }
  indices.push(...(m.index.length?m.index:Array.from({length:m.position.length/3},(_,i)=>i)).map(i=>i+offset));
 }
 const mesh=json.meshes.push({name,extras:{originalR15Parts:sourceParts},primitives:[{attributes:{POSITION:add(pos,'VEC3'),NORMAL:add(norm,'VEC3'),TEXCOORD_0:add(uv,'VEC2'),_EPIKCLOTHINGUV:add(cloth,'VEC3'),JOINTS_0:add(joints,'VEC4',5123),WEIGHTS_0:add(weights,'VEC4')},indices:add(indices,'SCALAR',5123),material:0}]})-1;
 const n=json.nodes.push({name,mesh,skin:0})-1;json.nodes[0].children.push(n);
}
const mapping={Idle:'idle',IdleVariation1:'idle1',IdleVariation2:'idle2',Walk:'run',Run:'run',SlowWalk:'walk',Jump:'jump',Fall:'fall',Climb:'climb',Swim:'swim',SwimIdle:'swimidle',Sit:'sit',ToolHold:'toolhold',ToolSlash:'toolslash',ToolLunge:'toollunge',Dance1:'dance1',Dance2:'dance2',Dance3:'dance3'};
for(const [name,key]of Object.entries(mapping)){
 const seq=sequences[key],clip={name,channels:[],samplers:[],extras:{sourceAsset:assets[key].id,sourceSHA256:assets[key].sha256,loop:seq.loop}};
 for(const part of names){
  let frames=seq.frames.filter(f=>f.poses[part]&&(f.poses[part].Weight??1)>0);if(!frames.length)continue;
  frames=[...frames];if(frames.at(-1).time<seq.frames.at(-1).time)frames.push({...frames.at(-1),time:seq.frames.at(-1).time});
  const times=add(frames.map(f=>f.time),'SCALAR'),translations=[],rotations=[];let previous=null;
  for(const f of frames){const m=c0s[part].clone().multiply(cf(f.poses[part].CFrame)),p=new Vector3,q=new Quaternion,s=new Vector3;m.decompose(p,q,s);q.normalize();if(previous&&q.dot(previous)<0)q.set(-q.x,-q.y,-q.z,-q.w);previous=q.clone();translations.push(...p.toArray());rotations.push(...q.toArray());}
  for(const [path,values,type]of [['translation',translations,'VEC3'],['rotation',rotations,'VEC4']]){const sampler=clip.samplers.push({input:times,output:add(values,type),interpolation:'LINEAR'})-1;clip.channels.push({sampler,target:{node:jointNodes[part],path}});}
 }
 json.animations.push(clip);
}
json.buffers[0].byteLength=byteLength;const bytes=encodeGLB(json,Buffer.concat(chunks));
await fs.mkdir(new URL('dist/assets/avatar/r15/',root),{recursive:true});await fs.writeFile(new URL('dist/assets/avatar/r15/Avatar-R15.glb',root),bytes);
console.log(JSON.stringify({bytes:bytes.length,actuatedJoints:links.length,bodyParts:names.length,renderMeshes:json.meshes.length,animations:json.animations.map(a=>a.name)}));
