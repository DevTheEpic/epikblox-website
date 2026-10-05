import * as T from 'three';

export function heldToolRoots(actor){
 const roots=[],hand=actor.model?.getObjectByName('RightShoulder');
 const visit=(node,inside=false)=>{if(node.visible===false)return;const tool=node.userData?.gameTool===true||node===actor.tool;if(tool&&!inside)roots.push(node);for(const child of node.children||[])visit(child,inside||tool);};
 if(hand)visit(hand);else if(actor.tool)visit(actor.tool);
 return roots;
}
export function createFirstPersonToolView(camera){
 const scene=new T.Scene(),holder=new T.Group();holder.name='FirstPersonTools';scene.add(holder);
 scene.add(new T.HemisphereLight(0xffffff,0x777777,2));const light=new T.DirectionalLight(0xffffff,2);light.position.set(-3,5,4);scene.add(light);
 const point=new T.Vector3();let signature='',entries=[],materials=[],geometries=[];
 const clear=()=>{holder.clear();for(const material of materials)material.dispose();for(const geometry of geometries)geometry.dispose();entries=[];materials=[];geometries=[];};
 return {
  update(actor,firstPerson){
   holder.visible=!!firstPerson&&!actor.dead;if(!holder.visible)return;
   const roots=heldToolRoots(actor),key=roots.map(node=>node.uuid).join('|');
   if(key!==signature){signature=key;clear();for(const root of roots)root.traverse(node=>{
    if(!node.isMesh)return;
    const copies=[].concat(node.material).map(material=>{const copy=material.clone();copy.depthTest=true;copy.depthWrite=!copy.transparent;copy.onBeforeCompile=material.onBeforeCompile;copy.customProgramCacheKey=material.customProgramCacheKey;materials.push(copy);return copy;});
    const geometry=node.isSkinnedMesh?node.geometry.clone():node.geometry;
    if(node.isSkinnedMesh){geometry.deleteAttribute('skinIndex');geometry.deleteAttribute('skinWeight');geometries.push(geometry);}
    const mesh=new T.Mesh(geometry,Array.isArray(node.material)?copies:copies[0]);mesh.frustumCulled=false;mesh.matrixAutoUpdate=false;holder.add(mesh);entries.push({source:node,mesh});
   });}
   actor.root.updateWorldMatrix(true,true);
   for(const {source,mesh} of entries){
    if(source.isSkinnedMesh){source.skeleton.update();const positions=mesh.geometry.attributes.position;for(let i=0;i<positions.count;i++){source.getVertexPosition(i,point);positions.setXYZ(i,point.x,point.y,point.z);}positions.needsUpdate=true;mesh.geometry.computeVertexNormals();}
    // Keep the actual grip, size, and animation. Only the tool is copied into the view.
    mesh.matrix.copy(source.matrixWorld);mesh.matrixWorldNeedsUpdate=true;
    let visible=true;for(let node=source;node&&node!==actor.root;node=node.parent)if(!node.visible)visible=false;mesh.visible=visible;
   }
  },
  render(renderer){if(!holder.visible||!entries.length)return;const autoClear=renderer.autoClear;renderer.autoClear=false;renderer.clearDepth();renderer.render(scene,camera);renderer.autoClear=autoClear;},
  dispose(){clear();holder.removeFromParent();}
 };
}
