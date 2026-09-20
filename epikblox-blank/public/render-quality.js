// Slow, bounded resolution changes avoid repeated canvas reallocations during a hitch.
export function createRenderQuality(renderer,{initial=.85,min=.5,max=.95,onResize=()=>{}}={}) {
 let scale=initial,elapsed=0,samples=0,slow=0,fast=0,cooldown=5;
 return {
  get scale(){return scale;},
  sample(dt){
   if(!(dt>0&&dt<.15))return;
   cooldown-=dt;elapsed+=dt;samples++;if(dt>1/40)slow++;if(dt<1/55)fast++;
   if(elapsed<3)return;
   let next=scale;
   if(cooldown<=0){if(slow/samples>.3)next=Math.max(min,scale-.1);else if(fast/samples>.92)next=Math.min(max,scale+.05);}
   if(Math.abs(next-scale)>.001){scale=next;renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio||1,1)*scale);onResize();cooldown=6;}
   elapsed=0;samples=slow=fast=0;
  }
 };
}
