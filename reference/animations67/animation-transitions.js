export const ANIMATION_BLEND={body:.32,equip:.45,attack:.16,returnToHold:.3};

// Separate body and shoulder layers let tools rise while legs keep walking.
export function createAnimationTransitions() {
  const lanes=new Map();
  function transition(name,next,seconds=ANIMATION_BLEND.body) {
    let lane=lanes.get(name);
    if(!lane){lane={current:null,weights:new Map(),elapsed:0,duration:0};lanes.set(name,lane);}
    if(lane.current===next)return;
    const previous=lane.current,first=lane.weights.size===0;
    for(const [action,item] of lane.weights)item.from=action.getEffectiveWeight();
    if(next&&!lane.weights.has(next)) {
      next.reset().setEffectiveTimeScale(1).setEffectiveWeight(0).play();
      if(previous&&previous.getClip().name.replace(/Armed$/,'')===next.getClip().name.replace(/Armed$/,''))next.time=previous.time;
      lane.weights.set(next,{from:0});
    }
    lane.current=next;lane.elapsed=0;
    lane.duration=name==='body'&&first?0:Math.max(0,seconds);
    if(!lane.duration)updateLane(lane,0);
  }
  function updateLane(lane,dt) {
    lane.elapsed+=dt;
    const t=lane.duration?Math.min(1,lane.elapsed/lane.duration):1,w=t*t*(3-2*t);
    for(const [action,item] of lane.weights) {
      const target=action===lane.current?1:0;
      action.setEffectiveWeight(item.from+(target-item.from)*w);
      if(t===1&&!target){action.stop();lane.weights.delete(action);}
    }
  }
  return {
    transition,
    update(dt){for(const lane of lanes.values())updateLane(lane,Math.max(0,dt));},
    stop(){for(const lane of lanes.values())for(const action of lane.weights.keys())action.stop();lanes.clear();}
  };
}
