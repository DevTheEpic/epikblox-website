import {Quaternion,Euler,MathUtils} from 'three';
import {parseGLB,encodeGLB} from './modern-r6-movement.mjs';
export const MOTION91=Object.freeze(['Idle','IdleVariation1','IdleVariation2','Walk','Run','SlowWalk','Climb','Jump','Fall','Swim','SwimIdle']);
const loops=new Set(['Idle','IdleVariation1','IdleVariation2','Walk','Run','SlowWalk','Climb','Swim','SwimIdle']);
const lerp=(a,b,t)=>a+(b-a)*t,smooth=t=>t*t*(3-2*t);
const keys=(list,t)=>{for(let i=1;i<list.length;i++)if(t<=list[i][0]){const a=list[i-1],b=list[i],u=smooth((t-a[0])/(b[0]-a[0]));return a.slice(1).map((v,j)=>lerp(v,b[j+1],u));}return list.at(-1).slice(1);};
// Original Epikblox poses: classic straight-arm R6 swing and elastic R15 knees,
// counter-rotating shoulders, relaxed breathing, raised-arm jump and swim crawl.
export function motionPose91(rig,clip,joint,t){
 const r15=rig==='R15',right=joint.startsWith('Right'),side=right?-1:1,p=2*Math.PI*(loops.has(clip)&&t===1?0:t),s=Math.sin(p+(right?0:Math.PI)),c=Math.cos(p+(right?0:Math.PI));
 const arm=joint.endsWith('Shoulder'),hip=joint.endsWith('Hip'),knee=joint.endsWith('Knee'),elbow=joint.endsWith('Elbow'),ankle=joint.endsWith('Ankle'),wrist=joint.endsWith('Wrist'),torso=joint==='TorsoJoint',waist=joint==='Waist',head=joint==='Neck';
 if(clip.startsWith('Idle')){
  if(torso)return [0,.65*Math.sin(p),.45*Math.sin(p)];if(waist)return [1.2*Math.sin(p),-.8*Math.sin(p),0];
  if(head)return [-1.3*Math.sin(p),clip==='IdleVariation1'?9*Math.sin(p):clip==='IdleVariation2'?-7*Math.sin(p):1.4*Math.sin(p),0];
  if(arm)return [-2+1.3*Math.sin(p),side*.8,side*(r15?5:3)];if(elbow)return [-8-2*Math.sin(p),0,0];return [0,0,0];
 }
 if(['Walk','Run','SlowWalk'].includes(clip)){
  const run=clip==='Run',swing=run?43:27;
  if(torso)return [run?7:2.5,r15?2.5*Math.sin(p):0,r15?1.1*Math.sin(p):.6*Math.sin(p)];
  if(waist)return [run?2:0,-4*Math.sin(p),-1.4*Math.sin(p)];if(head)return [run?-5:-2,2*Math.sin(p),0];
  if(arm)return [-swing*s-3,side*(r15?2:0),side*(run?6:3)];
  if(hip)return [swing*s+(run?4:0)*Math.sin(2*p),0,side*.8*Math.cos(2*p)];
  if(elbow)return [-(run?36:15)-(run?24:18)*Math.max(0,s),0,0];
  if(knee)return [4+(run?63:42)*Math.pow(Math.max(0,-s),1.4),0,0];
  if(ankle)return [-7*s-5*Math.max(0,-s),0,0];if(wrist)return [-3,0,0];return [0,0,0];
 }
 if(clip==='Climb'){
  if(arm)return [-112-33*s,0,side*6];if(hip)return [-16+30*s,0,side*2];if(elbow)return [-24+18*s,0,0];if(knee)return [22+18*s,0,0];if(torso)return [5,0,0];if(head)return [-8,0,0];return [0,0,0];
 }
 if(clip==='Jump'||clip==='Fall'){
  if(arm)return clip==='Jump'?keys([[0,-8,0,side*4],[.25,-85,0,side*13],[.7,-98,0,side*17],[1,-80,0,side*22]],t):keys([[0,-80,0,side*22],[.45,-20,0,side*47],[1,-20,0,side*47]],t);
  if(hip)return [right?-15:8,0,side*2];if(knee)return [clip==='Jump'?22:12,0,0];if(elbow)return [-13,0,0];if(torso)return [clip==='Jump'?5:0,0,0];return [0,0,0];
 }
 if(clip==='Swim'){
  if(torso)return [78,0,2*Math.sin(p)];if(waist)return [0,0,3*Math.sin(p)];if(head)return [-24,0,0];
  if(arm)return [-115+74*s,side*5,side*(14+5*c)];if(hip)return [19*s,0,0];if(knee)return [15+18*Math.max(0,-s),0,0];if(elbow)return [-22-24*Math.max(0,-s),0,0];return [0,0,0];
 }
 if(clip==='SwimIdle'){
  if(torso)return [6,0,1.5*Math.sin(p)];if(arm)return [-18+12*s,0,side*(37+8*c)];if(hip)return [8+9*s,0,side*5];if(knee)return [15+7*s,0,0];if(elbow)return [-22,0,0];return [0,0,0];
 }
 return [0,0,0];
}
export function buildAnimations91(bytes,rig,{pose=motionPose91,rootOffset=null,revision=91,durationOverrides={}}={}){
 const {json,binary}=parseGLB(bytes),chunks=[binary];let size=binary.length;const q=new Quaternion(),e=new Euler(),previous=new Quaternion();
 const base=json.animations.find(a=>a.name==='Walk'),targets=[...new Set(base.channels.map(c=>c.target.node))];
 const add=(array,type,components)=>{const b=Buffer.from(new Float32Array(array).buffer),view=json.bufferViews.length;json.bufferViews.push({buffer:0,byteOffset:size,byteLength:b.length});chunks.push(b);size+=b.length;const id=json.accessors.length;const min=Array(components).fill(Infinity),max=Array(components).fill(-Infinity);array.forEach((v,i)=>{min[i%components]=Math.min(min[i%components],v);max[i%components]=Math.max(max[i%components],v);});json.accessors.push({bufferView:view,componentType:5126,count:array.length/components,type,min,max});return id;};
 const durations={Idle:rig==='R15'?3.6:3,IdleVariation1:4.2,IdleVariation2:3.8,Walk:1.04,Run:rig==='R15'?.72:.68,SlowWalk:1.2,Climb:1.05,Jump:.6,Fall:.65,Swim:1.35,SwimIdle:2.4,...durationOverrides};
 const motions=MOTION91.filter(n=>!n.startsWith('IdleVariation')||rig==='R15');
 for(const name of motions){const duration=durations[name],count=loops.has(name)?49:25,times=Array.from({length:count},(_,i)=>i/(count-1)*duration),input=add(times,'SCALAR',1),animation={name,samplers:[],channels:[],extras:{epikMotionRevision:revision,style:'2018-inspired'}};
  for(const node of targets){const joint=json.nodes[node],rotation=[],position=[],origin=joint.translation||[0,0,0];
   for(let i=0;i<count;i++){const t=i/(count-1),angles=pose(rig,name,joint.name,t).map(MathUtils.degToRad);q.setFromEuler(e.set(...angles,'XYZ')).normalize();if(i&&q.dot(previous)<0)q.set(-q.x,-q.y,-q.z,-q.w);previous.copy(q);rotation.push(...q.toArray());const p=[...origin];if(joint.name==='TorsoJoint'){
    const phase=loops.has(name)&&t===1?0:t;
    if(name.startsWith('Idle'))p[1]+=.018*Math.sin(phase*Math.PI*2);
    if(['Walk','Run','SlowWalk'].includes(name))p[1]+=(name==='Run'?.07:.025)*(1-Math.cos(phase*Math.PI*4));
    if(name==='SwimIdle')p[1]+=.035*Math.sin(phase*Math.PI*2);
    if(rootOffset){const offset=rootOffset(rig,name,phase);for(let j=0;j<3;j++)p[j]=origin[j]+offset[j];}
   }position.push(...p);}
   for(const [path,values,type,n]of [['rotation',rotation,'VEC4',4],['translation',position,'VEC3',3]]){animation.channels.push({sampler:animation.samplers.length,target:{node,path}});animation.samplers.push({input,output:add(values,type,n),interpolation:'LINEAR'});}
  }
  const i=json.animations.findIndex(a=>a.name===name);if(i>=0)json.animations[i]=animation;else json.animations.push(animation);
 }
 json.buffers[0].byteLength=size;return encodeGLB(json,Buffer.concat(chunks));
}
