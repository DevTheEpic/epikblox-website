import * as T from 'three';

const BACK_SCALE=1.4;
const BACK_OFFSET=[0,.5,-.67];

function createBackHolder(actor,template){
 const bone=actor.model.getObjectByName('TorsoJoint');
 if(!bone)return null;
 const holder=new T.Group();holder.name='Boombox';holder.userData.gameTool=true;
 holder.position.set(...BACK_OFFSET);
 holder.scale.setScalar(BACK_SCALE);holder.add(template.clone(true));bone.add(holder);
 return holder;
}

export function createRadioHolder(actor,template,mode='hand'){
 if(mode==='back')return createBackHolder(actor,template);
 const bone=actor.model.getObjectByName('RightShoulder');
 const track=actor.actions.ToolHold?.getClip().tracks.find(t=>t.name==='RightShoulder.quaternion');
 if(!bone||!track)return null;
 const holder=new T.Group();holder.name='Boombox';holder.userData.gameTool=true;
 holder.position.set(-.5,-.5,1.64);
 holder.quaternion.fromArray(track.values).invert().multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),Math.PI/2));
 holder.scale.setScalar(2);holder.add(template.clone(true));bone.add(holder);
 return holder;
}

export function createRadioAudio(listener,element,volume){
 const source=new T.PositionalAudio(listener);
 source.setMediaElementSource(element);
 source.setDistanceModel('linear').setRefDistance(15).setMaxDistance(110).setRolloffFactor(1);
 source.setVolume(volume);source.position.set(0,-.34,0);
 return source;
}
