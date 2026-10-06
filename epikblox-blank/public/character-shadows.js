// Keep the shadow pass limited to the local avatar, including attached hats/tools.
// Watch additions so joining players, new bricks and late-loading hats obey it too.
export function installCharacterShadows(scene,character) {
  const watched=new WeakSet(),originalCasters=new WeakMap(),originalReceivers=new WeakMap(),materials=new WeakSet();

  function configureMaterial(material) {
    if(!material||materials.has(material)||!(material.isMeshPhongMaterial||
      material.isMeshLambertMaterial||material.isMeshStandardMaterial||material.isMeshToonMaterial))return;
    materials.add(material);
    const compile=material.onBeforeCompile,key=material.customProgramCacheKey();
    material.onBeforeCompile=function(shader,renderer) {
      compile.call(this,shader,renderer);
      shader.fragmentShader=shader.fragmentShader
        .replace('#include <shadowmap_pars_fragment>',
          '#include <shadowmap_pars_fragment>\n#include <shadowmask_pars_fragment>')
        .replace('#include <dithering_fragment>',
          '#include <dithering_fragment>\ngl_FragColor.rgb *= getShadowMask();');
    };
    material.customProgramCacheKey=()=>key+'|epik-black-character-shadow-1';
    material.needsUpdate=true;
  }

  function configureMaterials(object) {
    for(const material of Array.isArray(object.material)?object.material:[object.material])configureMaterial(material);
  }

  function ancestorMatches(object,predicate) {
    for(let parent=object;parent;parent=parent.parent)if(predicate(parent))return true;
    return false;
  }

  function watch(object,local=false,world=false,avatar=false) {
    local=local||object===character;
    world=world||object.userData.worldShadowReceiver===true;
    avatar=avatar||local||object.userData.avatarCharacter===true;
    if(object.isMesh||object.isLine||object.isPoints) {
      if(!originalCasters.has(object))originalCasters.set(object,object.castShadow);
      if(!originalReceivers.has(object))originalReceivers.set(object,object.receiveShadow);
      object.castShadow=local&&originalCasters.get(object);
      object.receiveShadow=world&&!avatar&&originalReceivers.get(object);
      configureMaterials(object);
    }
    if(!watched.has(object)) {
      watched.add(object);
      object.addEventListener('childadded',event=>watch(event.child,
        ancestorMatches(object,parent=>parent===character),
        ancestorMatches(object,parent=>parent.userData.worldShadowReceiver===true),
        ancestorMatches(object,parent=>parent===character||parent.userData.avatarCharacter===true)));
      if(object.isMesh) {
        const render=object.onBeforeRender;
        object.onBeforeRender=function(...args) {
          render.apply(this,args);
          configureMaterials(this);
        };
      }
    }
    for(const child of object.children)watch(child,local,world,avatar);
  }

  watch(scene);
}
