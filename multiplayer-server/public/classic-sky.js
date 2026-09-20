import * as T from 'three';
import {Lensflare,LensflareElement} from 'three/addons/objects/Lensflare.js';

export const CLOCK_TIME=14;

export function classicSunDirection(hour=CLOCK_TIME) {
  const angle=(hour-6)*Math.PI/12;
  return new T.Vector3(Math.cos(angle),Math.sin(angle)*.8,.45).normalize();
}

export async function createClassicSky(scene,camera,renderer,sunDirection,worldScene=scene) {
  const loader=new T.TextureLoader();
  const files=['sun.jpg','sun-rays.jpg','moon.jpg','moon-alpha.jpg','lensflare.jpg'];
  const textures=await Promise.all(files.map(name=>loader.loadAsync('/textures/2008/'+name)));
  const [sunMap,raysMap,moonMap,moonAlpha,flareMap]=textures;
  for(const texture of textures)texture.colorSpace=T.SRGBColorSpace;
  moonAlpha.colorSpace=T.NoColorSpace;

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
  sun.scale.multiplyScalar(4);
  const moon=disc(moonMap,8,false,moonAlpha);
  const flare=new Lensflare();
  const ghosts=[
    new LensflareElement(raysMap,180,0,new T.Color(.7,.6,.42)),
    new LensflareElement(flareMap,24,.35,new T.Color(.035,.06,.08)),
    new LensflareElement(flareMap,46,.6,new T.Color(.06,.045,.025)),
    new LensflareElement(flareMap,68,.85,new T.Color(.025,.045,.04)),
    new LensflareElement(flareMap,32,1.1,new T.Color(.05,.035,.025))
  ];
  const sizes=ghosts.map(ghost=>ghost.size);
  ghosts.forEach(ghost=>flare.addElement(ghost));
  worldScene.add(flare);
  const bufferSize=new T.Vector2();

  function update(direction) {
    if(direction){sunlight.copy(direction).normalize();moonlight.copy(sunlight).negate();}
    sun.position.copy(camera.position).addScaledVector(sunlight,distance);
    moon.position.copy(camera.position).addScaledVector(moonlight,distance);
    flare.position.copy(sun.position);
    sun.visible=flare.visible=sunlight.y>-.05;
    moon.visible=moonlight.y>-.05;
    renderer.getDrawingBufferSize(bufferSize);
    const scale=bufferSize.y/720;
    ghosts.forEach((ghost,i)=>{ghost.size=sizes[i]*scale;});
  }

  update();
  return {
    update,sun,moon,flare,
    dispose() {
      sun.removeFromParent();moon.removeFromParent();flare.removeFromParent();
      sun.material.dispose();moon.material.dispose();flare.dispose();
      textures.forEach(texture=>texture.dispose());
    }
  };
}


