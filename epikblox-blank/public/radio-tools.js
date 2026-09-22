import * as T from 'three';

export function createRadioHolder(actor,template){
 const bone=actor.model.getObjectByName('RightShoulder');
 const track=actor.actions.ToolHold?.getClip().tracks.find(t=>t.name==='RightShoulder.quaternion');
 if(!bone||!track)return null;
 const holder=new T.Group();holder.name='Boombox';holder.userData.gameTool=true;
 holder.position.set(-.5,-1.5,-.5);
 holder.quaternion.fromArray(track.values).invert().multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),Math.PI/2));
 holder.scale.setScalar(2.6);holder.add(template.clone(true));bone.add(holder);
 return holder;
}

export function createRadioAudio(listener,element,volume){
 const source=new T.PositionalAudio(listener);
 source.setMediaElementSource(element);
 source.setDistanceModel('linear').setRefDistance(15).setMaxDistance(110).setRolloffFactor(1);
 source.setVolume(volume);source.position.set(0,-.34,0);
 return source;
}
