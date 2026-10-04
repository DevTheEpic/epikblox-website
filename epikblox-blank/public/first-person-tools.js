import * as T from 'three';

export function heldToolRoots(actor){
 const roots=[],hand=actor.model?.getObjectByName('RightShoulder');
 const visit=(node,inside=false)=>{if(node.visible===false)return;const tool=node.userData?.gameTool===true||node===actor.tool;if(tool&&!inside)roots.push(node);for(const child of node.children||[])visit(child,inside||tool);};
 // Back-mounted radios stay on the back instead of appearing in the hand.
 if(hand)visit(hand);else if(actor.tool)visit(actor.tool);
 return roots;
}
export function createFirstPersonToolView(camera){
 const scene=new T.Scene(),viewCamera=new T.PerspectiveCamera(65,camera.aspect||1,.03,30);
 const holder=new T.Group();holder.name='FirstPersonTools';scene.add(holder);
 scene.add(new T.HemisphereLight(0xffffff,0x777777,2));const light=new T.DirectionalLight(0xffffff,2);light.position.set(-3,5,4);scene.add(light);
 const basis=new T.Matrix4(),inverse=new T.Matrix4(),point=new T.Vector3();
 const rotation=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),Math.PI),scale=new T.Vector3(.38,.38,.38);
 let signature='',entries=[],materials=[],geometries=[];
 const clear=()=>{holder.clear();for(const material of materials)material.dispose();for(const geometry of geometries)geometry.dispose();entries=[];materials=[];geometries=[];};
 function addMesh(source){
  const copies=[].concat(source.material).map(material=>{const copy=material.clone();copy.depthTest=true;copy.depthWrite=!copy.transparent;copy.onBeforeCompile=material.onBeforeCompile;copy.customProgramCacheKey=material.customProgramCacheKey;materials.push(copy);return copy;});
  const geometry=source.isSkinnedMesh?source.geometry.clone():source.geometry;
  if(source.isSkinnedMesh){geometry.deleteAttribute('skinIndex');geometry.deleteAttribute('skinWeight');geometries.push(geometry);}
  const mesh=new T.Mesh(geometry,Array.isArray(source.material)?copies:copies[0]);mesh.frustumCulled=false;mesh.matrixAutoUpdate=false;holder.add(mesh);entries.push({source,mesh});
 }
 return {
  update(actor,firstPerson){
   holder.visible=!!firstPerson&&!actor.dead;
   if(!holder.visible)return;
   const roots=heldToolRoots(actor),key=roots.map(node=>node.uuid).join('|')+'|'+(actor.parts?.rightarm?.uuid||'');
   if(key!==signature){signature=key;clear();if(roots.length){if(actor.parts?.rightarm)addMesh(actor.parts.rightarm);for(const root of roots)root.traverse(node=>{if(node.isMesh)addMesh(node);});}}
   actor.root.updateWorldMatrix(true,true);inverse.copy(actor.root.matrixWorld).invert();
   // A single avatar-to-camera transform preserves each grip and its actual scale.
   // Subtract the eye position before turning avatar +Z forward into camera -Z.
   basis.compose(new T.Vector3(-.12,-.10,-1.25),rotation,scale);
   basis.multiply(new T.Matrix4().makeTranslation(-(actor.headPoint?.x||0),-(actor.headPoint?.y||5.5),-(actor.headPoint?.z||0))).multiply(inverse);
   for(const {source,mesh} of entries){
    if(source.isSkinnedMesh){source.skeleton.update();const positions=mesh.geometry.attributes.position;for(let i=0;i<positions.count;i++){source.getVertexPosition(i,point);positions.setXYZ(i,point.x,point.y,point.z);}positions.needsUpdate=true;mesh.geometry.computeVertexNormals();}
    mesh.matrix.copy(basis).multiply(source.matrixWorld);mesh.matrixWorldNeedsUpdate=true;mesh.visible=source.visible;
   }
   if(viewCamera.aspect!==camera.aspect){viewCamera.aspect=camera.aspect;viewCamera.updateProjectionMatrix();}
  },
  render(renderer){if(!holder.visible||!entries.length)return;const autoClear=renderer.autoClear;renderer.autoClear=false;renderer.clearDepth();renderer.render(scene,viewCamera);renderer.autoClear=autoClear;},
  dispose(){clear();holder.removeFromParent();}
 };
}
