import * as T from 'three';

export const CROSS_FACES=[[3,1],[1,1],[2,0],[2,2],[2,1],[0,1]];
export function nightSkyAmount(daylight){return 1-T.MathUtils.smoothstep(daylight,.04,.72);}
export function cubeFromCross(image,{classic=false}={}){
 const size=Math.round(image.width/4),middle=classic?Math.floor((image.height-size)/2):size;
 if(!classic&&image.height!==size*3)throw Error('Night sky must use a four by three cube cross.');
 const rows=[[0,middle],[middle,size],[middle+size,image.height-middle-size]];
 // The original day atlas is 1023 × 766 rather than a perfect grid. Rounding
 // each boundary separately, with a one-pixel inset, keeps its transparent
 // padding out of the cube's corner samples.
 const tiles=CROSS_FACES.map(([column,row])=>{const tile=document.createElement('canvas');tile.width=tile.height=size;const [y,h]=rows[row],x=Math.round(column*image.width/4),end=Math.round((column+1)*image.width/4),inset=classic?1:0;tile.getContext('2d').drawImage(image,x+inset,y+inset,end-x-inset*2,h-inset*2,0,0,size,size);return tile;});
 const cube=new T.CubeTexture(tiles);cube.colorSpace=T.SRGBColorSpace;cube.generateMipmaps=false;cube.minFilter=cube.magFilter=T.LinearFilter;cube.needsUpdate=true;return cube;
}
export async function createDayNightSky(scene,day,daylight=1){
 const image=await new T.ImageLoader().loadAsync('/textures/sky/night-cross.png?v=2'),night=cubeFromCross(image);
 const uniforms={dayMap:{value:day},nightMap:{value:night},nightAmount:{value:nightSkyAmount(daylight)},skyTint:{value:new T.Color(1,1,1)}};
 const material=new T.ShaderMaterial({name:'Day and night cross skyboxes',uniforms,side:T.BackSide,depthWrite:false,depthTest:false,fog:false,
  vertexShader:'varying vec3 skyDirection;void main(){skyDirection=position;vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.0);gl_Position=p.xyww;}',
  fragmentShader:`uniform samplerCube dayMap;uniform samplerCube nightMap;uniform float nightAmount;uniform vec3 skyTint;varying vec3 skyDirection;
   void main(){vec3 dir=vec3(-skyDirection.x,skyDirection.yz);vec3 day=textureCube(dayMap,dir).rgb;vec3 night=textureCube(nightMap,dir).rgb;gl_FragColor=vec4(mix(day,night,nightAmount)*skyTint,1.0);
   #include <tonemapping_fragment>
   #include <colorspace_fragment>
   }`});
 const mesh=new T.Mesh(new T.BoxGeometry(2,2,2),material);mesh.frustumCulled=false;mesh.renderOrder=-100;scene.background=null;scene.add(mesh);
 return {day,night,get amount(){return uniforms.nightAmount.value;},reflection(){return uniforms.nightAmount.value>.5?night:day;},setTint(color){uniforms.skyTint.value.set(color);},update(dt,light){uniforms.nightAmount.value+=(nightSkyAmount(light)-uniforms.nightAmount.value)*(1-Math.exp(-Math.max(0,dt)/2.5));},dispose(){mesh.removeFromParent();mesh.geometry.dispose();material.dispose();night.dispose();}};
}
