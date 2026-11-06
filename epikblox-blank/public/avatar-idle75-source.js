import {AnimationMixer,LoopRepeat,Box3,Vector3} from 'three';
export function fitPreview(preview){
 const controls=preview.controls,camera=controls.object;
 if(!camera.isOrthographicCamera)return;
 preview.model.updateWorldMatrix(true,true);camera.updateMatrixWorld(true);
 const box=new Box3().setFromObject(preview.model),point=new Vector3();
 let extentX=0,extentY=0;
 for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]){
  point.set(x,y,z).applyMatrix4(camera.matrixWorldInverse);extentX=Math.max(extentX,Math.abs(point.x));extentY=Math.max(extentY,Math.abs(point.y));
 }
 camera.zoom=Math.min(1,(camera.right-camera.left)/2/(extentX*1.12),(camera.top-camera.bottom)/2/(extentY*1.12));
 controls.minZoom=Math.min(.55,camera.zoom*.6);camera.updateProjectionMatrix();controls.update();
}
export function startPreviewIdle(preview,{clock=()=>performance.now()}={}){
 const original=preview.renderer.render;
 let root,mixer,last=clock(),disposed=false;
 function refresh(){
  if(root===preview.model)return;
  mixer?.stopAllAction();if(root)mixer?.uncacheRoot(root);
  const clip=preview.animations.find(a=>a.name==='Idle');
  if(!clip)throw Error('Idle animation is unavailable.');
  root=preview.model;mixer=new AnimationMixer(root);mixer.clipAction(clip).setLoop(LoopRepeat,Infinity).play();last=clock();
 }
 refresh();
 preview.renderer.render=function(...args){
  refresh();const now=clock();mixer.update(Math.max(0,Math.min(.1,(now-last)/1000)));last=now;
  return original.apply(this,args);
 };
 preview.setAnimating(true);
 return {refresh,dispose(){if(disposed)return;disposed=true;preview.renderer.render=original;preview.setAnimating(false);mixer.stopAllAction();mixer.uncacheRoot(root);}};
}
