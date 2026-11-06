// Candidate values are design choices for EpikBlox's private lab, not claims
// about any other game's physics. These do not affect normal game sessions.
export const FEEL97=Object.freeze({
 walkSpeed:16,gravity:196.2,jumpSpeed:50,
 maxStepHeight:1.05,stepRiseSpeed:20,maxSlope:Math.PI/3+.001,
 colliderRadius:.85,skin:.035,snapDistance:.18,turnRate:20,
 jumpBufferSeconds:.12,coyoteSeconds:.06,jumpCooldownSeconds:.2,
 groundAcceleration:'instant',groundBraking:'instant',
 cameraReturnSpeed:24
});

export function cameraRecovery97(resolve){
 let previousDistance=null,previousWanted=null,lastHead=null,limited=null;
 return function(head,desired,out,dt=1/60){
  const wanted=desired.distanceTo(head);
  resolve(head,desired,out);
  let distance=out.distanceTo(head);
  const moved=lastHead?lastHead.distanceTo(head):0;
  // Zoom input and teleports are immediate. Only the release of an obstruction
  // is rate-limited; inward collision response and rotation stay immediate.
  const zoomChanged=previousWanted!==null&&Math.abs(wanted-previousWanted)>.1;
  if(previousDistance!==null&&!zoomChanged&&moved<4&&wanted>.7&&distance>previousDistance){
   const cap=previousDistance+FEEL97.cameraReturnSpeed*Math.max(0,Math.min(.1,dt));
   if(distance>cap){
    limited??=head.clone();limited.copy(out).sub(head).setLength(cap).add(head);
    resolve(head,limited,out);distance=out.distanceTo(head);
   }
  }
  previousDistance=distance;previousWanted=wanted;
  lastHead??=head.clone();lastHead.copy(head);
  return out;
 };
}
