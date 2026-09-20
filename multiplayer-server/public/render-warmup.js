import * as T from 'three';

export async function warmRenderer(renderer,scene,sky,camera,mapView,combatView,updateColors){
  const preview=combatView.preview();scene.add(preview);
  const hidden=[];
  scene.traverse(object=>{
    if(object.userData.spawnShield&&!object.visible){hidden.push(object);object.visible=true;}
  });
  updateColors(scene);
  const target=new T.WebGLRenderTarget(2,2,{depthBuffer:true});
  const previous=renderer.getRenderTarget(),autoClear=renderer.autoClear;
  try{
    await renderer.compileAsync(scene,camera);
    await renderer.compileAsync(sky,camera);
    for(const mesh of mapView.meshes)mesh.perObjectFrustumCulled=false;
    renderer.autoClear=true;renderer.setRenderTarget(target);
    renderer.render(sky,camera);renderer.render(scene,camera);
  }finally{
    renderer.setRenderTarget(previous);renderer.autoClear=autoClear;
    for(const mesh of mapView.meshes)mesh.perObjectFrustumCulled=true;
    for(const object of hidden)object.visible=false;
    preview.removeFromParent();target.dispose();
  }
}
