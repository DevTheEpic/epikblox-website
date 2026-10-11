import * as T from 'three';

// The old client drew these in its engine, rather than using CoreGui image art.
// Recreate the small outlined Arial label and always-visible rectangular bar.
export function createClassicNameplate(actor,{document:doc=globalThis.document,getViewportHeight=()=>doc.defaultView?.innerHeight||720}={}){
 const width=256,height=32,canvas=doc.createElement('canvas');canvas.width=width*2;canvas.height=height*2;
 const ctx=canvas.getContext('2d'),texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;texture.generateMipmaps=false;texture.minFilter=T.LinearFilter;
 const material=new T.SpriteMaterial({map:texture,transparent:true,depthWrite:false,depthTest:false,sizeAttenuation:false,toneMapped:false});
 const label=new T.Sprite(material);label.name='ClassicNameplate';label.renderOrder=1000;label.center.set(.5,0);label.visible=false;actor.root.add(label);
 const point=new T.Vector3(),viewPoint=new T.Vector3();let key='',dead=false;
 function status(data){
  dead=!!data.dead;
  const maximum=Number.isFinite(data.maxHealth)&&data.maxHealth>0?data.maxHealth:100;
  const ratio=T.MathUtils.clamp(Number.isFinite(data.health)?data.health/maximum:0,0,1);
  const name=String(data.name||'').slice(0,40),color=/^#[0-9a-f]{6}$/i.test(data.team||'')?data.team:'#ffffff';
  const next=JSON.stringify([name,color,Math.round(ratio*1000)]);if(next===key)return;key=next;
  ctx.setTransform(2,0,0,2,0,0);ctx.clearRect(0,0,width,height);
  ctx.font='bold 14px EpikFont,Arial,sans-serif';ctx.textAlign='center';ctx.textBaseline='alphabetic';ctx.lineJoin='round';ctx.lineWidth=2;ctx.strokeStyle='#000000';
  ctx.strokeText(name,width/2,15,width-8);ctx.fillStyle=color;ctx.fillText(name,width/2,15,width-8);
  ctx.fillStyle='#171717';ctx.fillRect(97,20,62,7);
  ctx.fillStyle='#d51c1c';ctx.fillRect(98,21,60,5);
  ctx.fillStyle='#00d000';ctx.fillRect(98,21,60*ratio,5);
  ctx.fillStyle='#70ec70';ctx.fillRect(98,21,60*ratio,1);
  texture.needsUpdate=true;
 }
 return{label,status,
  update(camera,visible=true){
   label.position.copy(actor.headPoint||new T.Vector3(0,5.5,0));label.position.y+=.7;
   actor.root.localToWorld(point.copy(label.position));viewPoint.copy(point).applyMatrix4(camera.matrixWorldInverse);
   const distance=point.distanceTo(camera.position);
   label.visible=visible&&!dead&&!actor.dead&&viewPoint.z<0&&distance<100;
   if(!label.visible)return;
   // Screen-sized text stays legible without growing when the camera gets close.
   const units=2*Math.tan(T.MathUtils.degToRad(camera.fov/2))/(Math.max(1,getViewportHeight())*camera.zoom);
   label.scale.set(width*units,height*units,1);material.opacity=T.MathUtils.clamp((100-distance)/15,0,1);
  },
  dispose(){label.removeFromParent();texture.dispose();material.dispose();}
 };
}
