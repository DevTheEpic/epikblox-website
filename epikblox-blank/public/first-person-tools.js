import * as T from 'three';

export function heldToolRoots(actor) {
  const roots=[];
  const visit=(node,inside=false)=>{
    const tool=node.userData?.gameTool===true||node===actor.tool;
    if(tool&&!inside)roots.push(node);
    for(const child of node.children||[])visit(child,inside||tool);
  };
  if(actor.model)visit(actor.model);
  return roots;
}

export function createFirstPersonToolView(camera) {
  const holder=new T.Group();holder.name='FirstPersonTools';camera.add(holder);
  let sources=[],signature='',materials=[];
  const clear=()=>{holder.clear();for(const material of materials)material.dispose();materials=[];};
  return {
    update(actor,firstPerson) {
      holder.visible=!!firstPerson&&!actor.dead;
      if(!holder.visible)return;
      const next=heldToolRoots(actor),key=next.map(node=>node.uuid).join('|');
      if(key===signature)return;
      signature=key;sources=next;clear();
      actor.root.updateWorldMatrix(true,true);
      const inverse=actor.root.matrixWorld.clone().invert();
      const assembly=new T.Group();
      for(const source of sources){
        source.traverse(node=>{
          if(!node.isMesh)return;
          const mesh=new T.Mesh(node.geometry,[].concat(node.material).map(material=>{
            const copy=material.clone();copy.depthTest=false;copy.depthWrite=false;materials.push(copy);return copy;
          }));
          if(!Array.isArray(node.material))mesh.material=mesh.material[0];
          const matrix=inverse.clone().multiply(node.matrixWorld);matrix.decompose(mesh.position,mesh.quaternion,mesh.scale);
          mesh.frustumCulled=false;mesh.renderOrder=1000;assembly.add(mesh);
        });
      }
      if(!assembly.children.length)return;
      const box=new T.Box3().setFromObject(assembly),size=box.getSize(new T.Vector3()),center=box.getCenter(new T.Vector3());
      const offset=new T.Group();offset.add(assembly);assembly.position.sub(center);offset.rotation.y=Math.PI;
      offset.scale.setScalar(1.5/Math.max(size.x,size.y,size.z,.1));offset.position.set(.62,-.53,-1.65);holder.add(offset);
    },
    dispose(){clear();holder.removeFromParent();}
  };
}
