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

export function poseCola(holder,drinking){
  holder.userData.poses[drinking?'drink':'hold'].decompose(holder.position,holder.quaternion,holder.scale);
}
