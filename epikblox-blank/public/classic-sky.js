import * as T from 'three';
import {Lensflare,LensflareElement} from 'three/addons/objects/Lensflare.js';

export const CLOCK_TIME=14;
export const SUN_DISC_FRACTION=.48;

export function sunFlarePixels(diameter,camera,depth,bufferHeight) {
  return depth>0?diameter*SUN_DISC_FRACTION*camera.projectionMatrix.elements[5]*bufferHeight/(2*depth):0;
}

export function classicSunDirection(hour=CLOCK_TIME) {
  const angle=(hour-6)*Math.PI/12;
  return new T.Vector3(Math.cos(angle),Math.sin(angle)*.8,.45).normalize();
}

export async function createClassicSky(scene,camera,renderer,sunDirection,worldScene=scene) {
  const loader=new T.TextureLoader();
  const files=['sun.jpg','sun-rays.jpg','moon.jpg','moon-alpha.jpg'];
  const textures=await Promise.all(files.map(name=>loader.loadAsync('/textures/2008/'+name)));
  const [sunMap,raysMap,moonMap,moonAlpha]=textures;
  for(const texture of textures)texture.colorSpace=T.SRGBColorSpace;
  sunMap.colorSpace=moonAlpha.colorSpace=T.NoColorSpace;

  const sunlight=sunDirection.clone().normalize();
  const moonlight=new T.Vector3(-sunlight.x,Math.max(.25,Math.abs(sunlight.y)*.5),-sunlight.z).normalize();
  const distance=Math.min(700,camera.far*.8);

  function disc(map,angle,additive,alphaMap=null) {
    const material=new T.SpriteMaterial({
      map,alphaMap,transparent:true,depthWrite:false,depthTest:false,
      blending:additive?T.AdditiveBlending:T.NormalBlending,
      toneMapped:false,fog:false
    });
    const sprite=new T.Sprite(material);
    sprite.scale.setScalar(2*distance*Math.tan(T.MathUtils.degToRad(angle/2)));
    sprite.renderOrder=10;
    scene.add(sprite);
    return sprite;
  }

  const sun=disc(null,20,false,sunMap);
  sun.material.color.set('#ffe3a1');
  sun.scale.multiplyScalar(1.25);
  sun.material.opacity=.88;
  // A softer edge and pale center blend slightly into the classic sky.
  sun.material.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <alphamap_fragment>',
      '#include <alphamap_fragment>\ndiffuseColor.a=smoothstep(.24,.60,diffuseColor.a);');
  };
  sun.material.customProgramCacheKey=()=> 'soft-classic-sun-2';
  const moon=disc(moonMap,8,false,moonAlpha);
  const flare=new Lensflare();
  const rays=new LensflareElement(raysMap,1,0,new T.Color(.32,.28,.18));
  flare.addElement(rays);
  worldScene.add(flare);
  const bufferSize=new T.Vector2();
  const viewPosition=new T.Vector3();

  function update(direction) {
    if(direction){sunlight.copy(direction).normalize();moonlight.copy(sunlight).negate();}
    sun.position.copy(camera.position).addScaledVector(sunlight,distance);
    moon.position.copy(camera.position).addScaledVector(moonlight,distance);
    flare.position.copy(sun.position);
    sun.visible=flare.visible=sunlight.y>-.05;
    moon.visible=moonlight.y>-.05;
    renderer.getDrawingBufferSize(bufferSize);
    viewPosition.copy(sun.position).applyMatrix4(camera.matrixWorldInverse);
    rays.size=sunFlarePixels(sun.scale.x,camera,-viewPosition.z,bufferSize.y);
  }

  update();
  return {
    update,sun,moon,flare,rays,
    dispose() {
      sun.removeFromParent();moon.removeFromParent();flare.removeFromParent();
      sun.material.dispose();moon.material.dispose();flare.dispose();
      textures.forEach(texture=>texture.dispose());
    }
  };
}

