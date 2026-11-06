export function createRenderQuality(renderer,{initial=.95,min=.75,max=.95,onResize=()=>{}}={}) {
 let mode='auto',scale=initial,elapsed=0,samples=0,slow=0,cooldown=5;
 const apply=()=>renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio||1,globalThis.matchMedia?.("(pointer:coarse)").matches?1.25:1.5)*scale);
 apply();
 return {
  get scale(){return scale;},
  refresh(){apply();},
  setMode(next){if(next!=='auto'&&!(Number.isInteger(next)&&next>=1&&next<=10))return;mode=next;scale=mode==='auto'?initial:.5+next*.05;elapsed=samples=slow=0;cooldown=5;apply();onResize();},
  sample(dt){
   if(mode!=='auto'||!(dt>0&&dt<.15))return;
   cooldown-=dt;elapsed+=dt;samples++;if(dt>1/40)slow++;
   if(elapsed<3)return;
   let next=scale;
   // A 60fps cap on a 144Hz monitor alternates two/three-refresh intervals.
   // Judge recovery by the sustained rate, rather than requiring almost every
   // individual frame to arrive faster than 55fps.
   if(cooldown<=0){if(slow/samples>.3)next=Math.max(min,scale-.1);else if(elapsed/samples<1/55)next=Math.min(max,scale+.05);}
   if(Math.abs(next-scale)>.001){scale=next;apply();onResize();cooldown=6;}
   elapsed=0;samples=slow=0;
  }
 };
}
