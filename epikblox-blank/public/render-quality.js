export function createRenderQuality(renderer,{initial=.95,min=.75,max=.95,onResize=()=>{}}={}) {
 let mode='auto',scale=initial,elapsed=0,samples=0,slow=0,fast=0,cooldown=5;
 const apply=()=>renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio||1,globalThis.matchMedia?.("(pointer:coarse)").matches?1.25:1.5)*scale);
 apply();
 return {
  get scale(){return scale;},
  refresh(){apply();},
  setMode(next){if(next!=='auto'&&!(Number.isInteger(next)&&next>=1&&next<=10))return;mode=next;scale=mode==='auto'?initial:.5+next*.05;elapsed=samples=slow=fast=0;cooldown=5;apply();onResize();},
  sample(dt){
   if(mode!=='auto'||!(dt>0&&dt<.15))return;
   cooldown-=dt;elapsed+=dt;samples++;if(dt>1/40)slow++;if(dt<1/55)fast++;
   if(elapsed<3)return;
   let next=scale;
   if(cooldown<=0){if(slow/samples>.3)next=Math.max(min,scale-.1);else if(fast/samples>.92)next=Math.min(max,scale+.05);}
   if(Math.abs(next-scale)>.001){scale=next;apply();onResize();cooldown=6;}
   elapsed=0;samples=slow=fast=0;
  }
 };
}
