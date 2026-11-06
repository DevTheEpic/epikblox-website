// This adapter is served only by the owner-only lab endpoint, never /game.js.
export function patchGameplayLab97(source,{mode='baseline'}={}){
 if(!['baseline','checkpoint'].includes(mode))throw Error('Unknown gameplay checkpoint');
 const once=(from,to)=>{if(source.split(from).length!==2)throw Error('Gameplay lab source changed: '+from.slice(0,65));source=source.replace(from,to);};
 once('n=!t||s.multiplayer===!0','n=false');
 once('scene:m,skyScene:x,renderer:_','lab97:{stop:()=>S.stop(),resume(){ko=performance.now();wi=0;S.start(sp)},advance(ms){sp(ko+ms)},resetClock(){wi=0;ko=performance.now()},resetInput:Y,resolveCamera:zi,renderedCamera:X,keys:Vi,physicsClass:Iu,get accumulator(){return wi},get sequence(){return qe},mapView:Ze},scene:m,skyScene:x,renderer:_');
 if(mode==='checkpoint'){
  once('var Io=1/60,Df=13,Ru=3.515206,Pu=16,L1=48,Py=40,un=Io/2,Ly=196.2,Rf=.85,Mr=.035,Dy=20',
   'var Io=1/60,Df=13,Ru=__feel97.maxStepHeight,Pu=__feel97.walkSpeed,L1=48,Py=40,un=Io/2,Ly=__feel97.gravity,Rf=__feel97.colliderRadius,Mr=__feel97.skin,Dy=__feel97.stepRiseSpeed');
  once('Lf=Math.PI/3+.001','Lf=__feel97.maxSlope');
  once('e.vy=50,e.stepTarget=null','e.vy=__feel97.jumpSpeed,e.stepTarget=null');
  once('e.jumpUntil=e.time+.12','e.jumpUntil=e.time+Math.max(__feel97.jumpBufferSeconds,un*1.01)');
  const coyote='e.time-e.lastGround<.06';if(source.split(coyote).length!==3)throw Error('Coyote anchors changed');source=source.replaceAll(coyote,'e.time-e.lastGround<__feel97.coyoteSeconds');
  once('e.jumpCooldown=e.time+.2','e.jumpCooldown=e.time+__feel97.jumpCooldownSeconds');
  once('If(v,-20*un,20*un)','If(v,-__feel97.turnRate*un,__feel97.turnRate*un)');
  once('i.enableSnapToGround(.18)','i.enableSnapToGround(__feel97.snapDistance)');
  if(!source.includes('dt.humanoid.ClearInput();Vi.clear()'))once('function Y(){Vi.clear()','function Y(){dt.jumpUntil=0;dt.input.j=false;Vi.clear()');
  once('Xe.position.lerpVectors(Cr,new I().copy(Cn.translation()),wi/Io).add(Ds),Xe.quaternion.slerpQuaternions(No,new rt().copy(Cn.rotation()),wi/Io)',
   'Xe.position.copy(Cn.translation()).add(Ds),Xe.quaternion.copy(Cn.rotation())');
  once('zi=u0(At)','zi=__camera97(u0(At))');
  once('zi(ju,Ku,L.position)','zi(ju,Ku,L.position,ee)');
  if(source.includes('/* EpikBlox Humanoid 104 */'))once('__bindHumanoid104(ce,dt);','At.humanoidOptions.carryPlatforms=true;__bindHumanoid104(ce,dt);');
  source='import {FEEL97 as __feel97,cameraRecovery97 as __camera97} from "/gameplay-feel97.js?v=97";\n'+source;
 }
 return source;
}
