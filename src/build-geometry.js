import * as T from 'three';
export function partGeometry(part) {
  const [x,y,z]=part.s;
  if(part.shape===0)return new T.SphereGeometry(.5,24,16).scale(x,y,z);
  if(part.shape===3)return new T.CylinderGeometry(.5,.5,1,24).scale(x,y,z);
  const geometry=new T.BoxGeometry(x,y,z);
  const position=geometry.attributes.position,uv=geometry.attributes.uv;
  for(let face=0;face<6;face++)for(let vertex=face*4;vertex<face*4+4;vertex++) {
    const px=position.getX(vertex),py=position.getY(vertex),pz=position.getZ(vertex);
    const u=face===0?-pz:face===1?pz:face===5?-px:px;
    const v=face===2?-pz:face===3?pz:py;
    const width=face<2?z:x,height=face===2||face===3?z:y;
    // Two studs across and four down in the source section: one stud per unit.
    uv.setXY(vertex,(u+width/2)/2,(v+height/2)/4);
  }
  return geometry;
}
export function resizeFace(part,axis,sign,amount,grid=1) {
  const step=axis===1?.4:grid,min=axis===1?.4:grid;
  const size=Math.min(256,Math.max(min,Math.round((part.s[axis]+sign*amount)/step)*step));
  const delta=size-part.s[axis],direction=new T.Vector3().setComponent(axis,1).applyQuaternion(new T.Quaternion().fromArray(part.q));
  const next=structuredClone(part);next.s[axis]=+size.toFixed(4);
  next.p=new T.Vector3().fromArray(part.p).addScaledVector(direction,sign*delta/2).toArray().map(n=>+n.toFixed(4));
  return next;
}
