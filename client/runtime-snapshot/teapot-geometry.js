import {TeapotGeometry} from 'three/addons/geometries/TeapotGeometry.js';
import {BufferGeometry,Vector3} from 'three';

// The classic Utah teapot, including the lid, handle, spout and bottom.
// Both the wearable GLB and the falling hazards use this same source shape.
export function createTeapotGeometry(){
  return new TeapotGeometry(1,8,true,true,true,true,true);
}

let hazardGeometry;
export function createTeapotHazardGeometry(){
  if(!hazardGeometry){
    const teapot=createTeapotGeometry();
    // Plain BufferGeometry clones avoid tessellating a new teapot per spawn.
    hazardGeometry=new BufferGeometry().copy(teapot);
    teapot.dispose();
    hazardGeometry.computeBoundingBox();
    const center=hazardGeometry.boundingBox.getCenter(new Vector3());
    const size=hazardGeometry.boundingBox.getSize(new Vector3());
    hazardGeometry.translate(-center.x,-center.y,-center.z);
    hazardGeometry.scale(1/size.x,1/size.y,1/size.z);
    hazardGeometry.computeBoundingBox();
    hazardGeometry.computeBoundingSphere();
  }
  // Dynamic parts own and dispose their geometry when replaced or reset.
  return hazardGeometry.clone();
}
