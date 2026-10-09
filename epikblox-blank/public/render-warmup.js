import * as T from 'three';

// Shader precompilation is optional: some drivers never resolve compileAsync.
export async function warmRenderer(renderer,scene,sky,camera,mapView,combatView,updateColors,{timeoutMs=1500}={}){
  const preview=combatView.preview();scene.add(preview);
  const hidden=[],culling=mapView.meshes.map(mesh=>[mesh,mesh.perObjectFrustumCulled]);
  scene.traverse(object=>{
    if(object.userData.spawnShield&&!object.visible){hidden.push(object);object.visible=true;}
  });
  const target=new T.WebGLRenderTarget(2,2,{depthBuffer:true});
  const previous=renderer.getRenderTarget(),autoClear=renderer.autoClear;
  let timer;
  try{
    updateColors(scene);
    const compiled=await Promise.race([
      Promise.all([renderer.compileAsync(scene,camera),renderer.compileAsync(sky,camera)]).then(()=>true),
      new Promise(resolve=>{timer=setTimeout(()=>resolve(false),timeoutMs);})
    ]);
    if(!compiled)return false;
    for(const [mesh] of culling)mesh.perObjectFrustumCulled=false;
    renderer.autoClear=true;renderer.setRenderTarget(target);
    renderer.render(sky,camera);renderer.render(scene,camera);
    return true;
  }catch(error){
    console.warn('Shader warm-up skipped:',error.message);
    return false;
  }finally{
    clearTimeout(timer);
    renderer.setRenderTarget(previous);renderer.autoClear=autoClear;
    for(const [mesh,value] of culling)mesh.perObjectFrustumCulled=value;
    for(const object of hidden)object.visible=false;
    preview.removeFromParent();target.dispose();
  }
}
