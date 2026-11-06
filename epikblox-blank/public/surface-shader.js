// Preserved for the avatar shader's legacy imports; avatars draw no surface studs.
export const surfaceColorGLSL=`
vec3 epikSurfaceColor(vec3 color,sampler2D tex,vec2 uv){
 return color*texture2D(tex,uv).rgb*2.0;
}
`;
export function applySurfaceMaterial(material,texture,kind='studs'){
 material.map=texture;
 material.normalMap=texture.userData.surfaceNormal||null;
 material.normalScale.set(1,1);
 material.bumpMap=null;material.bumpScale=0;
 material.shininess=35;material.specular.setHex(0x444444);
 material.defines={...material.defines};
 delete material.defines.EPIK_ROUND_STUDS;
 delete material.defines.EPIK_SQUARE_STUDS;
 material.userData.surfaceKind=kind;
 material.onBeforeCompile=shader=>{
  shader.vertexShader=shader.vertexShader.replace('#include <uv_vertex>',`#include <uv_vertex>
#if defined(USE_MAP) && defined(USE_NORMALMAP)
 vNormalMapUv=vMapUv;
#endif`);
  shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`#ifdef USE_MAP
 diffuseColor.rgb*=texture2D(map,vMapUv).rgb*2.0;
#endif`);
 };
 material.customProgramCacheKey=()=> 'epik-surfaces-normal-102';
 material.needsUpdate=true;
 return material;
}
