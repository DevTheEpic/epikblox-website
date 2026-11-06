const gait=action=>/^(Walk|Run|SlowWalk)(Armed)?$/.test(action?.getClip().name||'');
export function transitionMotion92(actor,next,duration,bodyDuration){
 const previous=actor.action,carry=previous&&gait(previous)&&gait(next),phase=carry?previous.time/previous.getClip().duration:null;
 const time=duration===bodyDuration?(carry?.2:actor.rigType==='R15'?.26:duration):duration;
 actor.transitions.transition('body',next,time);
 if(carry)next.time=((phase%1)+1)%1*next.getClip().duration;
}
