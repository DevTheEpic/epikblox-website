import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createProfileRig,createProfileVisibility} from './view-kernel.js?v=2';

const revision=2;
export async function loadViewBasis(){
 const response=await fetch('/assets/runtime/volume-set.glb?v=1',{signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw new Error('View data unavailable');
 return (await new GLTFLoader().parseAsync(await response.arrayBuffer(),'')).scene;
}
export function disposeViewBasis(basis){createProfileRig(basis).dispose();}

export function createViewProfile({basis,scene,camera,physics,mine,local,send,connected,now=()=>performance.now()}){
 const rig=createProfileRig(basis),visible=createProfileVisibility(camera,physics,mine),look=new T.Vector3(),eye=new T.Vector3();
 let active=null,armedAt=now(),probeAt=0,disposed=false,completed=false;
 function end(op='finish'){
  if(!active)return;const state=active;active=null;rig.root.removeFromParent();
  if(op!=='skip'){completed=true;rig.dispose();}
  if(op&&connected())send({type:'sample',op,revision,key:state.key});
 }
 function onVisibility(){if(document.hidden)end();}
 document.addEventListener('visibilitychange',onVisibility);
 return {
  get active(){return !!active;},
  arm(){if(!active&&!completed){armedAt=now();probeAt=0;}},
  receive(data){
   if(disposed||completed||data.revision!==revision)return;
   if(data.op==='end'){if(active?.key===data.key)end(null);return;}
   if(data.op!=='start'||active||!connected()||typeof data.key!=='string'||data.key.length>80||data.duration!==90000||!Array.isArray(data.at)||data.at.length!==3||!data.at.every(x=>Number.isFinite(x)&&Math.abs(x)<100000))return;
   rig.root.position.fromArray(data.at);rig.root.visible=false;scene.add(rig.root);
   active={key:data.key,expires:now()+data.duration,pending:true,seenAt:null};
  },
  update(time=now()){
   if(disposed||completed)return;
   if(!active){
    if(connected()&&!document.hidden&&mine.grounded&&!local.dead&&time-armedAt>=45000&&time>=probeAt){
     camera.getWorldDirection(look);camera.getWorldPosition(eye);send({type:'sample',op:'ready',revision,view:look.toArray(),eye:eye.toArray()});probeAt=time+8000;
    }
    return;
   }
   if(!connected()||document.hidden||local.dead||time>=active.expires){end();return;}
   const p=mine.body.translation();rig.root.lookAt(p.x,rig.root.position.y,p.z);
   if(Math.hypot(p.x-rig.root.position.x,p.z-rig.root.position.z)>180){end();return;}
   const seen=visible(rig.root);
   if(active.pending){
    if(seen){end('skip');return;}
    active.pending=false;rig.root.visible=true;
   }
   if(seen){active.seenAt??=time;if(time-active.seenAt>=180)end();}else active.seenAt=null;
  },
  dispose(){if(disposed)return;disposed=true;end(null);rig.dispose();document.removeEventListener('visibilitychange',onVisibility);}
 };
}
