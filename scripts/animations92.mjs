import {motionPose91,buildAnimations91} from './animations91.mjs';

// Periodic Hermite tangents carry momentum through poses, including the loop seam.
export function cycle92(keys,time){
 const t=((time%1)+1)%1,n=keys.length-1;
 let i=0;while(i<n-1&&t>keys[i+1][0])i++;
 const point=j=>j<0?[keys[n-1][0]-1,keys[n-1][1]]:j>n?[keys[1][0]+1,keys[1][1]]:keys[j];
 const a=point(i),b=point(i+1),before=point(i-1),after=point(i+2),span=b[0]-a[0],u=(t-a[0])/span;
 const ma=(b[1]-before[1])/(b[0]-before[0]),mb=(after[1]-a[1])/(after[0]-a[0]);
 return (2*u**3-3*u*u+1)*a[1]+(u**3-2*u*u+u)*span*ma+(-2*u**3+3*u*u)*b[1]+(u**3-u*u)*span*mb;
}
const walk={hip:[[0,-32],[.16,-19],[.34,14],[.5,29],[.66,8],[.83,-26],[1,-32]],knee:[[0,10],[.16,19],[.34,8],[.5,29],[.66,62],[.83,38],[1,10]],ankle:[[0,12],[.16,6],[.34,-10],[.5,-19],[.66,-6],[.83,15],[1,12]]};
const run={hip:[[0,-48],[.17,-18],[.36,36],[.52,26],[.7,-38],[.87,-60],[1,-48]],knee:[[0,16],[.17,25],[.36,30],[.52,80],[.7,103],[.87,48],[1,16]],ankle:[[0,12],[.17,-5],[.36,-22],[.52,-15],[.7,-6],[.87,18],[1,12]]};
export function motionPose92(rig,clip,joint,t){
 const r15=rig==='R15',right=joint.startsWith('Right'),side=right?-1:1,p=2*Math.PI*t,phase=(t+(right?0:.5))%1,q=2*Math.PI*phase;
 const arm=joint.endsWith('Shoulder'),hip=joint.endsWith('Hip'),knee=joint.endsWith('Knee'),elbow=joint.endsWith('Elbow'),ankle=joint.endsWith('Ankle'),wrist=joint.endsWith('Wrist');
 const a=motionPose91(rig,clip,joint,t);
 if(['Walk','Run','SlowWalk'].includes(clip)){
  const fast=clip==='Run';
  if(!r15){
   // Keep the R6 rhythm; only loosen upper-body follow-through.
   if(arm)return [-(fast?41:26)*Math.sin(q-.12)-3,side*.9*Math.sin(q-.28),side*(fast?5:3)+.7*Math.cos(q)];
   if(joint==='TorsoJoint')return [fast?6:2,1.25*Math.sin(p-.18),.9*Math.sin(p)];
   if(joint==='Neck')return [a[0]+.7*Math.cos(2*p),-.8*Math.sin(p-.35),-.5*Math.sin(p)];
   return a;
  }
  const gait=fast?run:walk;
  if(hip)return [cycle92(gait.hip,phase),2.5*Math.sin(q),side*1.3+1.4*Math.sin(p)];
  if(knee)return [Math.max(3,cycle92(gait.knee,phase)),0,0];
  if(ankle)return [cycle92(gait.ankle,phase),0,-side*1.2*Math.sin(q)];
  if(arm)return [(fast?35:26)*Math.cos(q-.18)-5,side*3+3*Math.sin(q-.3),side*(fast?10:7)+1.6*Math.sin(q)];
  if(elbow)return [-(fast?49:22)+(fast?23:14)*Math.cos(q-.42),side*1.2*Math.sin(q),0];
  if(wrist)return [-3+4*Math.sin(q-.7),0,side*2*Math.sin(q-.55)];
  if(joint==='TorsoJoint')return [(fast?7:2.5)+1.4*Math.sin(2*p-.4),3.5*Math.sin(p),2.2*Math.sin(p-.2)];
  if(joint==='Waist')return [(fast?3:1)+2*Math.sin(2*p-.65),-7*Math.sin(p-.15),-2.8*Math.sin(p-.35)];
  if(joint==='Neck')return [-(fast?5:2)-1.2*Math.sin(2*p-.85),2.8*Math.sin(p-.25),.8*Math.sin(p-.45)];
 }
 if(r15&&clip.startsWith('Idle')){
  if(arm)return [-3+2*Math.sin(p-.22),side*1.2,side*6+1.2*Math.sin(p-.4)];
  if(elbow)return [-10-3*Math.sin(p-.55),0,0];
  if(wrist)return [1.4*Math.sin(p-.8),0,side*.8];
  if(knee)return [2.3+1.1*Math.sin(p),0,0];
  if(hip)return [-1.5-.7*Math.sin(p),0,side*.5];
  if(joint==='Waist')return [1.8*Math.sin(p-.2),1.5*Math.sin(p-.6),.7*Math.sin(p)];
 }
 if(r15&&clip==='Climb'){
  if(elbow)return [-32+22*Math.sin(q-.35),0,0];
  if(knee)return [30+24*Math.sin(q-.2),0,0];
  if(wrist)return [-8+7*Math.sin(q-.6),0,0];
  if(joint==='Waist')return [3+2*Math.sin(2*p),-4*Math.sin(p),2*Math.sin(p-.2)];
 }
 if(r15&&['Swim','SwimIdle'].includes(clip)){
  if(elbow)return [-(clip==='Swim'?36:26)-20*Math.sin(q-.45),0,0];
  if(wrist)return [-7+9*Math.sin(q-.8),0,side*2];
  if(knee)return [24+15*Math.sin(q-.35),0,0];
 }
 return a;
}
export function rootOffset92(rig,clip,t){
 const p=2*Math.PI*t,r15=rig==='R15';
 if(['Walk','Run','SlowWalk'].includes(clip)){
  if(!r15)return [0,(clip==='Run'?.06:.023)*(1-Math.cos(2*p)),0];
  return [(clip==='Run'?.045:.035)*Math.sin(p-.2),cycle92([[0,0],[.125,-.045],[.25,.04],[.375,.025],[.5,0],[.625,-.045],[.75,.04],[.875,.025],[1,0]],t)*(clip==='Run'?1.6:1),.015*Math.sin(2*p-.3)];
 }
 if(clip.startsWith('Idle'))return [r15?.012*Math.sin(p):0,.018*Math.sin(p),0];
 if(clip==='SwimIdle')return [0,.035*Math.sin(p),0];
 return [0,0,0];
}
export const buildAnimations92=(bytes,rig)=>buildAnimations91(bytes,rig,{pose:motionPose92,rootOffset:rootOffset92,revision:92});
