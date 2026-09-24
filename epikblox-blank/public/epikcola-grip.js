import * as T from 'three';
import {COLA_GRIPS} from './epikcola-config.js';

function gripMatrix(grip){
  return new T.Matrix4().makeBasis(
    new T.Vector3(...grip.right).normalize(),
    new T.Vector3(...grip.up).normalize(),
    new T.Vector3(...grip.forward).negate().normalize()
  ).setPosition(...grip.position);
}

export function createColaHolder(actor,template){
  const bone=actor.model.getObjectByName('RightShoulder');
  const track=actor.actions.ToolHold?.getClip().tracks.find(t=>t.name==='RightShoulder.quaternion');
  if(!bone||!track)return null;
  const holder=new T.Group();holder.name='EpikCola';holder.userData.gameTool=true;
  // Right-hand attachment, expressed in the existing classic avatar's bone space.
  const rotation=new T.Quaternion().fromArray(track.values).invert()
    .multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),Math.PI));
  const hand=new T.Matrix4().compose(new T.Vector3(-.5,-1.5,0),rotation,new T.Vector3(1,1,1));
  holder.userData.poses={};
  for(const [name,grip] of Object.entries(COLA_GRIPS))holder.userData.poses[name]=hand.clone().multiply(gripMatrix(grip).invert());
  holder.add(template.clone(true));bone.add(holder);poseCola(holder,false);
  return holder;
}

export function poseCola(holder,drinking,dt=Infinity){
  const pose=holder.userData.poses[drinking?'drink':'hold'];
  if(!Number.isFinite(dt)){pose.decompose(holder.position,holder.quaternion,holder.scale);return;}
  const target=holder.userData.poseTarget||(holder.userData.poseTarget={p:new T.Vector3(),q:new T.Quaternion(),s:new T.Vector3()});
  pose.decompose(target.p,target.q,target.s);
  const alpha=1-Math.exp(-Math.max(0,dt)/.12);
  holder.position.lerp(target.p,alpha);holder.quaternion.slerp(target.q,alpha);holder.scale.lerp(target.s,alpha);
}
