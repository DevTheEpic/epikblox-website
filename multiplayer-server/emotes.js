import {randomInt} from 'node:crypto';

export const DANCES=Object.freeze([182435998,182491037,182491065,182436842,182491248,182491277,182436935,182491368,182491423]);
const playing=new WeakMap(),sequences=new WeakMap();

function canDance(player){
  const a=player?.actor;
  return a&&!player.accountPaused&&!a.dead&&a.grounded&&a.state==='Idle'&&!a.input?.j&&Math.hypot(a.input?.x||0,a.input?.z||0)<.05;
}

export function startDance(player,now=performance.now(),choose=randomInt){
  if(!canDance(player))return false;
  const n=(sequences.get(player)||0)+1;
  sequences.set(player,n);
  playing.set(player,{clip:DANCES[choose(DANCES.length)],n,started:now});
  return true;
}

export function updateEmote(player){
  if(!canDance(player))playing.delete(player);
}

export function emoteStatus(player,now=performance.now()){
  updateEmote(player);
  const value=playing.get(player);
  return {emote:value?{clip:value.clip,n:value.n,age:Math.max(0,(now-value.started)/1000)}:null};
}
