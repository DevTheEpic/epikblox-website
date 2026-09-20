export function takeInput(player) {
  const frame=player.queue.shift();
  player.consumedFrame=frame||null;
  if(frame) {
    player.actor.ack=frame.n;
    return frame;
  }
  return {x:0,z:0,j:false};
}

export function acknowledgeInput(player) {
  if(!player.consumedFrame)return;
  const p=player.actor.body.translation();
  player.actor.ackPosition=[p.x,p.y,p.z];
  player.consumedFrame=null;
}
