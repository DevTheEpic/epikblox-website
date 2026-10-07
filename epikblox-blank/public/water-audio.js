import * as T from 'three';

// Original generated water sounds require no third-party audio request.
export function waterSoundBuffers(context){
 const make=(duration,splash)=>{
  const buffer=context.createBuffer(1,Math.round(context.sampleRate*duration),context.sampleRate),data=buffer.getChannelData(0);let seed=splash?82731:192041,low=0,slow=0;
  for(let i=0;i<data.length;i++){
   seed=(Math.imul(seed,1664525)+1013904223)>>>0;const noise=seed/2147483648-1,t=i/context.sampleRate;
   low+=.12*(noise-low);slow+=.012*(noise-slow);
   const envelope=splash?Math.min(1,t/.012)*Math.exp(-t*4.7):Math.pow(Math.sin(Math.PI*t/duration),2)*(.58+.25*Math.sin(t*8)+.17*Math.sin(t*19));
   const drops=splash?Math.sin(t*(410-200*t)*Math.PI*2)*Math.exp(-t*16)*.12:Math.sin(t*2*Math.PI*(130+70*Math.sin(t*5)))*Math.pow(Math.max(0,Math.sin(t*21)),8)*.015;
   data[i]=Math.max(-1,Math.min(1,((low-slow)*3.7+slow*.6)*envelope+drops));
  }
  return buffer;
 };
 return {splash:make(1.1,true),swim:make(2.5,false)};
}
export function createWaterAudio(listener){
 const buffers=waterSoundBuffers(listener.context),players=new Map();let time=0;
 function sounds(actor){
  if(players.has(actor))return players.get(actor);
  const make=(buffer,loop)=>{const sound=new T.PositionalAudio(listener);sound.setBuffer(buffer).setLoop(loop).setRefDistance(9).setMaxDistance(65).setRolloffFactor(1.2);sound.position.y=2;actor.root.add(sound);return sound;};
  const value={splash:make(buffers.splash,false),swim:make(buffers.swim,true),wet:false,lastSplash:-100};players.set(actor,value);return value;
 }
 return {tick(dt){time+=dt;},update(actor,wet,speed=0,vertical=0){
   if(!wet&&!players.has(actor))return;const entry=sounds(actor);wet=!!wet&&!actor.dead;
   if(wet&&!entry.wet&&time-entry.lastSplash>.8&&listener.context.state==='running'){
    if(entry.splash.isPlaying)entry.splash.stop();entry.splash.setVolume(Math.min(.8,.23+speed*.018+Math.abs(vertical)*.012));entry.splash.play();entry.lastSplash=time;
   }
   entry.wet=wet;const moving=wet&&speed>.4&&listener.context.state==='running';
   entry.swim.setVolume(Math.min(.42,.08+speed*.025));entry.swim.setPlaybackRate(.85+Math.min(1,speed/16)*.3);
   if(moving&&!entry.swim.isPlaying)entry.swim.play();else if(!moving&&entry.swim.isPlaying)entry.swim.stop();
  },remove(actor){const entry=players.get(actor);if(!entry)return;for(const sound of [entry.splash,entry.swim]){if(sound.isPlaying)sound.stop();sound.disconnect();sound.removeFromParent();}players.delete(actor);},dispose(){for(const actor of [...players.keys()])this.remove(actor);}};
}
