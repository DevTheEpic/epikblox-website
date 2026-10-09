export function takeInput(player,now=Date.now()) {
  const frame=player.queue.shift();
  player.consumedFrame=frame||null;
  if(frame) {
    if(player.inputGapAdvanced){player.actor.revision++;player.inputGapAdvanced=false;}
    player.lastFrameAt=now;
    player.actor.waitingForInput=false;
    player.actor.ack=frame.n;
    return frame;
  }
  player.lastFrameAt??=now;
  // A missing packet is not an extra gravity/step frame. Keep the input timeline
  // deterministic during normal jitter, but do not suspend falls indefinitely.
  player.actor.waitingForInput=now-player.lastFrameAt<1000;
  if(!player.actor.waitingForInput)player.inputGapAdvanced=true;
  return {x:0,z:0,j:false};
}

export function acknowledgeInput(player) {
  if(!player.consumedFrame)return;
  const p=player.actor.body.translation();
  player.actor.ackPosition=[p.x,p.y,p.z];
  player.consumedFrame=null;
}
