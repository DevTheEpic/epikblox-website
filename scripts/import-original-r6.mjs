import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {Matrix4,Quaternion,Vector3} from 'three';
import {parseGLB,encodeGLB} from './modern-r6-movement.mjs';

const root=new URL('../',import.meta.url);
const mapping={Idle:'idle',Walk:'run',Climb:'climb',Jump:'jump',Fall:'fall'};
// Standard R6 Motor6D C0 rotations, followed by the rig's -Z to +Z conversion.
// Pose CFrames live in joint space, not the rendered part's local axes.
const rootBasis=new Matrix4().set(-1,0,0,0, 0,0,1,0, 0,1,0,0, 0,0,0,1);
const front=new Matrix4().makeRotationY(Math.PI);
const bones={Torso:['TorsoJoint',rootBasis],Head:['Neck',rootBasis],
 'Right Arm':['RightShoulder',new Matrix4().makeRotationY(Math.PI/2)],
 'Left Arm':['LeftShoulder',new Matrix4().makeRotationY(-Math.PI/2)],
 'Right Leg':['RightHip',new Matrix4().makeRotationY(Math.PI/2)],
 'Left Leg':['LeftHip',new Matrix4().makeRotationY(-Math.PI/2)]};

export function convertPose(name,pose,rest){
 const basis=front.clone().multiply(bones[name][1]),r=pose.CFrame.rotation;
 const rotation=new Matrix4().set(r[0],r[1],r[2],0,r[3],r[4],r[5],0,r[6],r[7],r[8],0,0,0,0,1);
 const q=new Quaternion().setFromRotationMatrix(basis.clone().multiply(rotation).multiply(basis.clone().invert())).normalize();
 const p=new Vector3(...pose.CFrame.position).applyMatrix4(basis).add(new Vector3(...rest));
 return {rotation:q.toArray(),translation:p.toArray()};
}

export function importSequences(original,sequences){
 const {json,binary}=parseGLB(original),chunks=[binary];let offset=binary.length;
 const append=(values,type)=>{
  const width=type==='SCALAR'?1:type==='VEC3'?3:4;
  const data=Buffer.alloc(values.length*4);values.forEach((v,i)=>data.writeFloatLE(v,i*4));
  const view=json.bufferViews.push({buffer:0,byteOffset:offset,byteLength:data.length})-1;chunks.push(data);offset+=data.length;
  const accessor={bufferView:view,componentType:5126,count:values.length/width,type};
  if(type==='SCALAR'){accessor.min=[Math.min(...values)];accessor.max=[Math.max(...values)];}
  return json.accessors.push(accessor)-1;
 };
 for(const [clipName,sourceName] of Object.entries(mapping)){
  const source=sequences[sourceName],clip={name:clipName,samplers:[],channels:[],extras:{sourceAsset:sourceName,source:'Roblox R6 KeyframeSequence',loop:source.loop}};
  for(const [part,[bone]] of Object.entries(bones)){
   const node=json.nodes.findIndex(n=>n.name===bone);if(node<0)throw Error('Missing R6 bone '+bone);
   const frames=source.frames.filter(f=>f.poses[part]&&(f.poses[part].Weight??1)>0);
   if(!frames.length)continue;
   // Empty terminal Keyframes still define sequence length in Roblox. glTF
   // needs an explicit held pose so its loader keeps that exact duration.
   if(frames.at(-1).time<source.frames.at(-1).time)frames.push({...frames.at(-1),time:source.frames.at(-1).time});
   const times=append(frames.map(f=>f.time),'SCALAR');
   const converted=frames.map(f=>convertPose(part,f.poses[part],json.nodes[node].translation||[0,0,0]));
   for(const path of ['rotation','translation']){
    if(path==='rotation')for(let i=1;i<converted.length;i++){
     const a=converted[i-1].rotation,b=converted[i].rotation;
     if(a.reduce((n,v,j)=>n+v*b[j],0)<0)converted[i].rotation=b.map(v=>-v);
    }
    const output=append(converted.flatMap(p=>p[path]),path==='rotation'?'VEC4':'VEC3');
    const sampler=clip.samplers.push({input:times,output,interpolation:'LINEAR'})-1;
    clip.channels.push({sampler,target:{node,path}});
   }
  }
  const index=json.animations.findIndex(a=>a.name===clipName);if(index<0)throw Error('Missing animation slot');json.animations[index]=clip;
 }
 json.buffers[0].byteLength=offset;
 return encodeGLB(json,Buffer.concat(chunks));
}

if(process.argv[1]&&new URL('file://'+process.argv[1]).href===import.meta.url){
 const original=await fs.readFile(new URL('reference/animations67/Avatar-before.glb',root));
 if(createHash('sha256').update(original).digest('hex')!=='1c66f652b7c3bbf10201dbb9b68d092b5699023dd5c5af83250a448dccf12ef7')throw Error('Avatar baseline mismatch');
 const sequences=JSON.parse(await fs.readFile(new URL('reference/animations70/keyframes.json',root)));
 const bytes=importSequences(original,sequences);
 for(const path of ['src/Avatar-2008.glb','dist/src/Avatar-2008.glb'])await fs.writeFile(new URL(path,root),bytes);
 console.log(JSON.stringify({bytes:bytes.length,replaced:Object.keys(mapping),originalAssetIds:[180435571,180426354,180436334,125750702,180436148],preserved:['Sit','ToolHold','ToolSlash','ToolLunge','rig','geometry','materials']}));
}
