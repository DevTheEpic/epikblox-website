import {healthColorTransfer} from './core-ui-2017-port.js?v=86';

export const NAMEPLATE_FONT='Epik Source Sans 2017';
const fonts=new WeakMap();
export function loadNameplateFont(doc){
 if(!doc?.fonts||!doc.defaultView?.FontFace)return Promise.resolve(false);
 if(!fonts.has(doc)){
  const face=new doc.defaultView.FontFace(NAMEPLATE_FONT,'url(/assets/fonts-2017/SourceSansPro-Regular.woff)',{weight:'400',style:'normal'});
  doc.fonts.add(face);fonts.set(doc,face.load().then(()=>true,()=>false));
 }
 return fonts.get(doc);
}
export const nameplateFontSize=distance=>distance<20?24:distance<50?18:12;
export const nameplateOpacity=distance=>Math.max(0,Math.min(1,(100-distance)/10));
export function healthState(data){
 const maximum=Number.isFinite(data.maxHealth)?Math.max(0,data.maxHealth):100;
 const value=data.dead?0:Number.isFinite(data.health)?Math.min(maximum,Math.max(0,data.health)):maximum;
 return {maximum,value,fraction:maximum>0?value/maximum:0};
}
export function nameStroke(color){
 const rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)/255);
 const luminance=(116*Math.cbrt(.25*rgb[0]+.21*rgb[1]+.0722*rgb[2])-16)/100;
 return luminance>=.52?'rgba(49,49,49,.5)':'rgba(227,227,227,.5)';
}
// Humanoid::renderBillboardImpl: SourceSans, 24/18/12px distance bands,
// 2px health fill, stepped border, and Shepard-interpolated health colors.
export function drawNameplate(ctx,data,fontSize,{width=384,height=40,scale=2}={}){
 const {maximum,fraction}=healthState(data),name=String(data.name||'').slice(0,40);
 const team=/^#[0-9a-f]{6}$/i.test(data.team||'')?data.team:'#ffffff';
 ctx.setTransform(scale,0,0,scale,0,0);ctx.clearRect(0,0,width,height);
 ctx.font=`400 ${fontSize}px "${NAMEPLATE_FONT}",Arial,sans-serif`;ctx.textAlign='center';ctx.textBaseline='bottom';ctx.lineJoin='round';ctx.lineWidth=2;
 ctx.strokeStyle=nameStroke(team);ctx.strokeText(name,width/2,26,width-8);ctx.fillStyle=team;ctx.fillText(name,width/2,26,width-8);
 if(maximum<=0)return;
 const w=fontSize*4,x=width/2-w/2,y=30,bar='rgb('+healthColorTransfer(fraction).join(',')+')';
 ctx.fillStyle=bar;
 for(const r of [[x,y-3,w,1],[x,y+4,w,1],[x-3,y-2,3,6],[x+w,y-2,3,6]])ctx.fillRect(...r);
 ctx.fillStyle='rgba(101,100,100,.5)';ctx.fillRect(x,y-2,w,6);
 ctx.fillStyle='rgb(100,100,100)';ctx.fillRect(x-2,y-1,2,4);ctx.fillRect(x+w,y-1,2,4);
 ctx.fillStyle=bar;ctx.fillRect(x,y,w*fraction,2);
}
export function createNameplate2017(actor,{engine:T,document:doc=globalThis.document,getViewportHeight=()=>doc.defaultView?.innerHeight||720,getViewerPosition}={}){
 const width=384,height=40,canvas=doc.createElement('canvas');canvas.width=width*2;canvas.height=height*2;
 const ctx=canvas.getContext('2d'),texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;texture.generateMipmaps=false;texture.minFilter=T.LinearFilter;
 const material=new T.SpriteMaterial({map:texture,transparent:true,depthWrite:false,depthTest:true,sizeAttenuation:false,toneMapped:false});
 const label=new T.Sprite(material);label.name='Nameplate2017';label.renderOrder=1000;label.center.set(.5,.3);label.visible=false;label.frustumCulled=false;actor.root.add(label);
 const point=new T.Vector3(),viewPoint=new T.Vector3(),cameraPoint=new T.Vector3(),headOffset=new T.Vector3();
 let boundModel,headFrame;
 function bindHead(){
  if(boundModel===actor.model)return;boundModel=actor.model;
  headFrame=boundModel?.getObjectByName('HeadFrame')||boundModel?.getObjectByName('Neck');
  if(headFrame){actor.root.updateMatrixWorld(true);actor.root.localToWorld(headOffset.copy(actor.headPoint||new T.Vector3(0,5.5,0)));headFrame.worldToLocal(headOffset);}
 }
 bindHead();
 let data={name:'',health:100,maxHealth:100,dead:false},key='',fontSize=24,disposed=false,dirty=true;
 function paint(){
  if(disposed||!ctx)return;
  const state=healthState(data),next=JSON.stringify([data.name,data.team,state.maximum,state.fraction,fontSize]);
  if(!dirty&&key===next)return;key=next;dirty=false;drawNameplate(ctx,data,fontSize,{width,height});texture.needsUpdate=true;
  label.userData.health=state.value;label.userData.maxHealth=state.maximum;label.userData.username=data.name;label.userData.fontSize=fontSize;
 }
 loadNameplateFont(doc).then(loaded=>{if(loaded&&!disposed){dirty=true;paint();}});
 return {label,status(next){for(const k of ['name','team','health','maxHealth','dead'])if(Object.hasOwn(next,k))data[k]=next[k];paint();},
  update(camera,visible=true){
   bindHead();
   if(headFrame){headFrame.updateWorldMatrix(true,false);point.copy(headOffset);headFrame.localToWorld(point);}else actor.root.localToWorld(point.copy(actor.headPoint||headOffset.set(0,5.5,0)));
   point.y+=1.5;label.position.copy(point);actor.root.worldToLocal(label.position);
   viewPoint.copy(point).applyMatrix4(camera.matrixWorldInverse);camera.getWorldPosition(cameraPoint);
   const distance=point.distanceTo(cameraPoint),viewer=getViewerPosition?.(),range=viewer?point.distanceTo(viewer):distance;
   label.visible=doc.documentElement.dataset.epikGuiHidden!=='true'&&visible&&!data.dead&&!actor.dead&&viewPoint.z<0&&range<100&&actor.root.visible!==false;
   if(!label.visible)return;
   const nextSize=nameplateFontSize(distance);if(nextSize!==fontSize){fontSize=nextSize;paint();}
   const units=camera.isOrthographicCamera?(camera.top-camera.bottom)/(Math.max(1,getViewportHeight())*camera.zoom):2*Math.tan(camera.fov*Math.PI/360)/(Math.max(1,getViewportHeight())*camera.zoom);
   label.scale.set(width*units,height*units,1);material.opacity=nameplateOpacity(range);
  },dispose(){disposed=true;label.removeFromParent();texture.dispose();material.dispose();}
 };
}
