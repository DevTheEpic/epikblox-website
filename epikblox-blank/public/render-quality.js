// Start at full viewport resolution. Only sustained slow frames lower it,
// with a smaller floor so busy maps never turn into a half-resolution blur.
export function createRenderQuality(renderer,{initial=1,min=.8,max=1,onResize=()=>{}}={}) {
 let scale=initial,elapsed=0,samples=0,slow=0,fast=0,cooldown=5;
 const apply=()=>renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio||1,2)*scale);
 apply();
 return {
  get scale(){return scale;},
  refresh(){apply();},
  sample(dt){
   if(!(dt>0&&dt<.15))return;
   cooldown-=dt;elapsed+=dt;samples++;if(dt>1/40)slow++;if(dt<1/55)fast++;
   if(elapsed<3)return;
   let next=scale;
   if(cooldown<=0){if(slow/samples>.3)next=Math.max(min,scale-.1);else if(fast/samples>.92)next=Math.min(max,scale+.05);}
   if(Math.abs(next-scale)>.001){scale=next;apply();onResize();cooldown=6;}
   elapsed=0;samples=slow=fast=0;
  }
 };
}
