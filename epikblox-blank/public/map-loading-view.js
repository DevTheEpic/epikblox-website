import * as T from 'three';

// Show the real map's shapes, positions and colors as its optimized meshes build.
export function createMapLoadingView(scene,map){
  const root=new T.Group(),camera=new T.PerspectiveCamera(60,1,.1,10000),box=new T.Box3();
  const geometries=[new T.SphereGeometry(.5,12,8),new T.BoxGeometry(1,1,1),new T.CylinderGeometry(.5,.5,1,12).rotateZ(Math.PI/2)];
  const material=new T.MeshLambertMaterial(),batches=geometries.map(g=>new T.InstancedMesh(g,material,map.parts.length));
  for(const mesh of batches){mesh.count=0;mesh.frustumCulled=false;root.add(mesh);}scene.add(root);
  const matrix=new T.Matrix4(),p=new T.Vector3(),q=new T.Quaternion(),s=new T.Vector3(),color=new T.Color();
  const partBox=new T.Box3();
  for(const part of map.parts){if(part.alpha<=0)continue;matrix.compose(p.fromArray(part.visualPosition||part.p),q.fromArray(part.q),s.fromArray(part.visualSize||part.s));partBox.set(new T.Vector3(-.5,-.5,-.5),new T.Vector3(.5,.5,.5)).applyMatrix4(matrix);box.union(partBox);}
  if(box.isEmpty())box.set(new T.Vector3(-30,0,-30),new T.Vector3(30,5,30));
  const center=box.getCenter(new T.Vector3()),size=box.getSize(new T.Vector3());let shown=0,finished=false,lastAspect=0;
  function resize(aspect){if(aspect===lastAspect)return;lastAspect=aspect;camera.aspect=aspect;
    const height=Math.max(size.x/aspect,size.z)*.6/Math.tan(T.MathUtils.degToRad(camera.fov/2))+20;
    camera.position.set(center.x,box.max.y+height,center.z+.001);camera.up.set(0,0,-1);camera.lookAt(center);
    camera.far=Math.max(1000,height+size.y+500);camera.updateProjectionMatrix();
  }
  resize(1);
  return {camera,resize,reveal(count){if(finished)return;
    while(shown<Math.min(count,map.parts.length)){const part=map.parts[shown++];if(part.alpha<=0)continue;
      const shape=part.visualShape??part.shape,mesh=batches[shape===0?0:shape===2?2:1];
      matrix.compose(p.fromArray(part.visualPosition||part.p),q.fromArray(part.q),s.fromArray(part.visualSize||part.s));
      mesh.setMatrixAt(mesh.count,matrix);mesh.setColorAt(mesh.count,color.set(part.color));mesh.count++;
    }
    for(const mesh of batches){mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;}
  },finish(){if(finished)return;finished=true;root.removeFromParent();for(const mesh of batches)mesh.dispose();geometries.forEach(g=>g.dispose());material.dispose();}};
}
