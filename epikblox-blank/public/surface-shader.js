// The strip already contains its shading. Tint it without procedural relief.
export const surfaceColorGLSL=`
vec3 epikSurfaceColor(vec3 color,sampler2D tex,vec2 uv){
 return color*texture2D(tex,uv).rgb*2.0;
}
`;
export function applySurfaceMaterial(material,texture,kind='studs'){
 material.map=texture;
 material.bumpMap=null;material.bumpScale=0;
 material.shininess=0;material.specular.setHex(0x000000);
 material.defines={...material.defines};
 delete material.defines.EPIK_ROUND_STUDS;
 delete material.defines.EPIK_SQUARE_STUDS;
 material.userData.surfaceKind=kind;
 material.onBeforeCompile=shader=>{
  shader.fragmentShader=surfaceColorGLSL+shader.fragmentShader.replace('#include <map_fragment>',`#ifdef USE_MAP
 diffuseColor.rgb=epikSurfaceColor(diffuseColor.rgb,map,vMapUv);
#endif`);
 };
 material.customProgramCacheKey=()=> 'epik-supplied-surfaces-7';
 material.needsUpdate=true;
 return material;
}
