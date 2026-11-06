import {Quaternion,Euler,MathUtils} from 'three';

// Original motion authored for Epikblox's six-part rig. The runtime calls its
// ground-movement state "Walk"; that slot now contains the run cycle at every
// movement speed. Keep its name so existing clients and servers select it.
export const MOVEMENT_CLIPS=Object.freeze(['Idle','Walk','Climb','Jump','Fall']);
const LOOPING=new Set(['Idle','Walk','Climb']);
const smooth=t=>t*t*(3-2*t);
function poseKeys(keys,t){
 for(let i=1;i<keys.length;i++){
  if(t>keys[i][0])continue;
  const [a,...from]=keys[i-1],[b,...to]=keys[i],u=smooth((t-a)/(b-a));
  return from.map((v,j)=>v+(to[j]-v)*u);
 }
 return keys.at(-1).slice(1);
}

export function movementPose(clip,joint,phase){
 const right=joint.startsWith('Right'),arm=joint.endsWith('Shoulder'),side=right?-1:1;
 const t=Math.max(0,Math.min(1,phase)),p=(LOOPING.has(clip)&&t===1?0:t)*Math.PI*2;
 if(clip==='Idle'){
  // Relaxed breathing instead of the old marching-in-place idle.
  return arm?[-3+1.8*Math.sin(p),side*(1.5+.8*Math.cos(p)),side*(4.5+1.2*Math.sin(p))]:[.35*Math.sin(p+side*.3),0,side*.2*Math.sin(p)];
 }
 if(clip==='Walk'){
  const stride=p+(right?0:Math.PI);
  if(arm)return [-40*Math.sin(stride+.16)-5*Math.sin(2*stride+.32),side*(2+2*Math.cos(stride)),side*(5+1.8*Math.cos(2*stride))];
  // A quick recovery and longer push-off give the block legs a running gait.
  return [39*Math.sin(stride)+5*Math.sin(2*stride),side*1.3*Math.sin(stride),side*.8*(1-Math.cos(2*stride))];
 }
 if(clip==='Climb'){
  const reach=p+(right?0:Math.PI);
  return arm?[-115-34*Math.sin(reach),side*5,side*(7+3*Math.cos(reach))]:[-15+27*Math.sin(reach),0,side*2];
 }
 if(clip==='Jump'){
  if(arm)return poseKeys([[0,-16,side*2,side*7],[.18,-98,side*4,side*16],[.48,-106,side*5,side*20],[1,-82,side*5,side*23]],t);
  return right?poseKeys([[0,-5,0,0],[.2,-31,0,-3],[.5,-21,0,-2],[1,-10,0,-2]],t):poseKeys([[0,0,0,0],[.2,-19,0,3],[.5,2,0,2],[1,8,0,2]],t);
 }
 if(clip==='Fall'){
  if(arm)return poseKeys([[0,-82,side*5,side*23],[.28,-38,side*8,side*52],[.65,-29,side*7,side*48],[1,-29,side*7,side*48]],t);
  return right?poseKeys([[0,-10,0,-2],[.35,-15,0,-3],[1,-15,0,-3]],t):poseKeys([[0,8,0,2],[.35,11,0,3],[1,11,0,3]],t);
 }
 throw Error('Unsupported movement clip '+clip);
}

export function parseGLB(bytes){
 const buffer=Buffer.from(bytes);
 if(buffer.readUInt32LE(0)!==0x46546c67||buffer.readUInt32LE(4)!==2||buffer.readUInt32LE(8)!==buffer.length)throw Error('Invalid GLB');
 const jsonLength=buffer.readUInt32LE(12),binHeader=20+jsonLength;
 if(buffer.readUInt32LE(16)!==0x4e4f534a||buffer.readUInt32LE(binHeader+4)!==0x004e4942)throw Error('Unexpected GLB chunks');
 return {json:JSON.parse(buffer.subarray(20,binHeader).toString()),binary:buffer.subarray(binHeader+8,binHeader+8+buffer.readUInt32LE(binHeader))};
}

export function encodeGLB(json,binary){
 const text=Buffer.from(JSON.stringify(json)),jsonBytes=Buffer.alloc(Math.ceil(text.length/4)*4,0x20);text.copy(jsonBytes);
 const bin=Buffer.alloc(Math.ceil(binary.length/4)*4);binary.copy(bin);
 const header=Buffer.alloc(20),binHeader=Buffer.alloc(8);
 header.writeUInt32LE(0x46546c67,0);header.writeUInt32LE(2,4);header.writeUInt32LE(28+jsonBytes.length+bin.length,8);header.writeUInt32LE(jsonBytes.length,12);header.writeUInt32LE(0x4e4f534a,16);
 binHeader.writeUInt32LE(bin.length,0);binHeader.writeUInt32LE(0x004e4942,4);
 return Buffer.concat([header,jsonBytes,binHeader,bin]);
}

export function replaceMovement(bytes){
 const {json,binary:original}=parseGLB(bytes),binary=Buffer.from(original),replaced=[];
 const allowed=new Set(MOVEMENT_CLIPS),euler=new Euler(0,0,0,'XYZ'),quaternion=new Quaternion();
 for(const animation of json.animations){
  if(!allowed.has(animation.name))continue;
  for(const channel of animation.channels){
   if(channel.target.path!=='rotation')continue;
   const joint=json.nodes[channel.target.node].name;
   if(!/^(Right|Left)(Shoulder|Hip)$/.test(joint))throw Error('Unexpected R6 movement joint');
   const sampler=animation.samplers[channel.sampler],accessor=json.accessors[sampler.output],times=json.accessors[sampler.input];
   const view=json.bufferViews[accessor.bufferView],timeView=json.bufferViews[times.bufferView];
   if(accessor.type!=='VEC4'||accessor.componentType!==5126||times.componentType!==5126||accessor.count!==times.count||sampler.interpolation!=='LINEAR')throw Error('Unexpected R6 movement layout');
   const start=(view.byteOffset||0)+(accessor.byteOffset||0),stride=view.byteStride||16,timeStart=(timeView.byteOffset||0)+(times.byteOffset||0);
   const duration=binary.readFloatLE(timeStart+(times.count-1)*4),min=[Infinity,Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity,-Infinity];
   for(let i=0;i<accessor.count;i++){
    const phase=binary.readFloatLE(timeStart+i*4)/duration,angles=movementPose(animation.name,joint,phase).map(MathUtils.degToRad);
    quaternion.setFromEuler(euler.set(...angles,'XYZ')).normalize();
    for(const [axis,value] of quaternion.toArray().entries()){
     const exact=Math.fround(value);binary.writeFloatLE(exact,start+i*stride+axis*4);min[axis]=Math.min(min[axis],exact);max[axis]=Math.max(max[axis],exact);
    }
   }
   accessor.min=min;accessor.max=max;
  }
  replaced.push(animation.name);
 }
 if(replaced.length!==MOVEMENT_CLIPS.length)throw Error('Expected all five R6 movement clips');
 return {bytes:encodeGLB(json,binary),replaced};
}
