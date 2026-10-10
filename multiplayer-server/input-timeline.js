export function takeInput(player,now=Date.now()) {
  // Respawns, moderation pauses and reconnects invalidate old movement batches.
  if(player.inputRevision!==undefined&&player.inputRevision!==player.actor.revision)resetInputTimeline(player,now);
  player.inputRevision=player.actor.revision;
  const elapsed=Math.max(0,now-(player.inputCreditAt??now));
  player.inputCredit=Math.min(900,(player.inputCredit??1)+elapsed*60/1000);
  player.inputCreditAt=now;
  const frame=player.queue.shift();
  player.consumedFrame=frame||null;
  if(frame) {
    player.inputGapAdvanced=false;player.idlePosition=null;
    player.inputCredit=Math.max(0,player.inputCredit-1);
    player.lastFrameAt=now;
    player.actor.waitingForInput=false;
    player.actor.ack=frame.n;
    return frame;
  }
  player.lastFrameAt??=now;
  // A missing packet is not an extra gravity/step frame. Keep the input timeline
  // deterministic during normal jitter, but do not suspend falls indefinitely.
  player.actor.waitingForInput=now-player.lastFrameAt<(player.inputGraceMs??2500);
  player.idlePosition=player.actor.waitingForInput?null:player.actor.body.translation();
  return {x:0,z:0,j:false};
}

export function acknowledgeInput(player) {
  if(!player.consumedFrame){
    const before=player.idlePosition,at=player.actor.body.translation();
    if(before&&!player.inputGapAdvanced&&Math.hypot(at.x-before.x,at.y-before.y,at.z-before.z)>.001){
      player.actor.revision++;player.inputRevision=player.actor.revision;
      player.actor.ackPosition=null;player.inputGapAdvanced=true;
    }
    return;
  }
  const p=player.actor.body.translation();
  player.actor.ackPosition=[p.x,p.y,p.z];
  player.consumedFrame=null;
}

export function resetInputTimeline(player,now=Date.now()) {
  player.queue.length=0;player.consumedFrame=null;
  player.inputRevision=player.actor.revision;player.inputGapAdvanced=false;
  player.lastFrameAt=now;player.actor.waitingForInput=true;
  player.inputCredit=1;player.inputCreditAt=now;
}

// Bounded catch-up spends time already earned while packets were delayed. A
// sender cannot run faster by submitting extra frames; the room still ticks once.
export function catchUpInputs(player,physics,now=Date.now()) {
  for(let n=0;n<2&&player.queue.length>3&&player.inputCredit>=1;n++) {
    const input=takeInput(player,now);physics.advanceActor(player.actor,input);acknowledgeInput(player);
  }
}
