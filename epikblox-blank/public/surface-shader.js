// Outlines belong to the diffuse texture; light and shadow only shape the relief.
// Quantized plateaus discard photographic grain from the old relief atlas.
export const surfaceHeightGLSL=`
float epikSurfaceHeight(sampler2D tex,vec2 uv){
 float h=texture2D(tex,uv).r;
 if(h>.43&&h<.57)return .5;
 if(h>=.57&&h<.69)return .627;
 if(h>=.69)return .745;
 if(h>.36)return .4;
 return .3;
}
vec3 epikSurfaceInk(vec3 color,sampler2D tex,vec2 uv){
 float outline=1.0-smoothstep(.25,.38,texture2D(tex,uv).r);
 return color*mix(1.0,.35,outline);
}
`;
export function applySurfaceMaterial(material,outline,relief){
 material.map=outline;material.bumpMap=relief;material.bumpScale=.12;
 material.onBeforeCompile=shader=>{
  shader.fragmentShader=surfaceHeightGLSL+shader.fragmentShader
   .replace('#include <map_fragment>','#ifdef USE_MAP\ndiffuseColor.rgb=epikSurfaceInk(diffuseColor.rgb,map,vMapUv);\n#endif')
   .replace('#include <bumpmap_pars_fragment>',`#ifdef USE_BUMPMAP
uniform sampler2D bumpMap;uniform float bumpScale;
vec2 dHdxy_fwd(){
 vec2 dx=dFdx(vBumpMapUv),dy=dFdy(vBumpMapUv);
 float h=epikSurfaceHeight(bumpMap,vBumpMapUv);
 return bumpScale*vec2(epikSurfaceHeight(bumpMap,vBumpMapUv+dx)-h,epikSurfaceHeight(bumpMap,vBumpMapUv+dy)-h);
}
vec3 perturbNormalArb(vec3 surf_pos,vec3 surf_norm,vec2 dHdxy,float faceDirection){
 vec3 sx=normalize(dFdx(surf_pos)),sy=normalize(dFdy(surf_pos));
 vec3 r1=cross(sy,surf_norm),r2=cross(surf_norm,sx);
 float det=dot(sx,r1)*faceDirection;
 return normalize(abs(det)*surf_norm-sign(det)*(dHdxy.x*r1+dHdxy.y*r2));
}
#endif`);
 };
 material.customProgramCacheKey=()=> 'epik-surfaces-outlined-smooth-1';
 return material;
}
