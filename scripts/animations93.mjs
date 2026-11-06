import {motionPose92,rootOffset92} from './animations92.mjs';
import {buildAnimations91} from './animations91.mjs';
const deg=180/Math.PI;
export function runLeg93(t){
 const phase=((t%1)+1)%1,stance=.44,u=phase<stance?phase/stance:(phase-stance)/(1-stance),swing=phase>=stance;
 const z=swing?-.62+1.24*(u*u*(3-2*u)):.62-1.24*u;
 const bob=.025*Math.cos(4*Math.PI*t),y=-1.43-bob+(swing?.48*Math.sin(Math.PI*u)**2:0),lean=4*Math.PI/180;
 const localY=y*Math.cos(lean)+z*Math.sin(lean),localZ=-y*Math.sin(lean)+z*Math.cos(lean),length=.8;
 const knee=Math.acos(Math.max(-1,Math.min(1,(localY*localY+localZ*localZ-2*length*length)/(2*length*length))));
 const hip=Math.atan2(-localZ,-localY)-Math.atan2(length*Math.sin(knee),length+length*Math.cos(knee));
 return {hip:hip*deg,knee:knee*deg,ankle:-(hip+knee)*deg-4,stance:!swing};
}
export function motionPose93(rig,clip,joint,t){
 if(rig!=='R15'||clip!=='Run')return motionPose92(rig,clip,joint,t);
 const right=joint.startsWith('Right'),side=right?-1:1,phase=t+(right?0:.5),p=t*Math.PI*2,q=phase*Math.PI*2,leg=runLeg93(phase);
 if(joint.endsWith('Hip'))return [leg.hip,0,0];
 if(joint.endsWith('Knee'))return [leg.knee,0,0];
 if(joint.endsWith('Ankle'))return [leg.ankle,0,0];
 if(joint==='TorsoJoint')return [4,0,0];
 if(joint==='Waist')return [1,-3*Math.sin(p),0];
 if(joint==='Neck')return [-4,1.5*Math.sin(p),0];
 if(joint.endsWith('Shoulder'))return [29*Math.cos(q-.1)-4,side*2,side*8];
 if(joint.endsWith('Elbow'))return [-43+13*Math.cos(q-.28),0,0];
 if(joint.endsWith('Wrist'))return [3*Math.sin(q-.4),0,0];
 return motionPose92(rig,clip,joint,t);
}
export const rootOffset93=(rig,clip,t)=>rig==='R15'&&clip==='Run'?[0,-.17+.025*Math.cos(4*Math.PI*t),0]:rootOffset92(rig,clip,t);
export const buildAnimations93=bytes=>buildAnimations91(bytes,'R15',{pose:motionPose93,rootOffset:rootOffset93,revision:93,durationOverrides:{Run:.65}});
