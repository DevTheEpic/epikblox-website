export function createDancePlayback(actor,now=()=>performance.now()){
  let current=null,cancelled=0;
  function reset(){
    if(!actor.transitions)actor.action?.stop();actor.action=null;
    actor.setState(actor.state||'Idle');
  }
  return {
    clear(){current=null;cancelled=0;reset();},
    sync(info){
      const valid=info&&Number.isSafeInteger(info.n)&&info.n>cancelled&&Number.isFinite(info.age)&&info.age>=0&&actor.actions['Dance'+info.clip]&&!actor.dead;
      if(!valid){if(current){current=null;reset();}return;}
      if(current?.n===info.n&&current.clip===info.clip)return;
      current={clip:info.clip,n:info.n,age:info.age,received:now()};reset();
    },
    cancel(){
      if(!current)return;
      cancelled=Math.max(cancelled,current.n);current=null;reset();
    },
    state(state){return state==='Idle'&&current?'Dance'+current.clip:state;},
    start(action){
      if(current&&action.getClip().name.startsWith('Dance'))action.time=(current.age+(now()-current.received)/1000)%action.getClip().duration;
    }
  };
}
