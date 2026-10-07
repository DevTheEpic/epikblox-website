// The supplied atlas supplies the B artwork. Analytic square edges keep the
// buttons legible, then soften subpixel detail before it creates interference.
export const STUD_PROFILE=Object.freeze({halfWidth:.28,cornerRadius:.065,outline:.018,bevel:.012,shadowLength:.11});
export const surfaceHeightGLSL=`
const float epikStudHalfWidth=${STUD_PROFILE.halfWidth};
const float epikStudCorner=${STUD_PROFILE.cornerRadius};
const float epikStudOutline=${STUD_PROFILE.outline};
const float epikStudBevel=${STUD_PROFILE.bevel};
const float epikStudShadowLength=${STUD_PROFILE.shadowLength};
float epikSurfaceFootprint(vec2 uv){
 // Measure the unwrapped coordinates: fract/edge derivatives alias at seams.
 vec2 span=abs(dFdx(uv))+abs(dFdy(uv));
 return max(span.x,span.y);
}
float epikSurfaceDetail(float footprint){
 return 1.0-smoothstep(.18,.65,footprint);
}
float epikSquareDistance(vec2 p,float size,float corner){
 vec2 q=abs(p)-vec2(size-corner);
 return length(max(q,0.0))+min(max(q.x,q.y),0.0)-corner;
}
float epikStudHeight(vec2 uv){
 float edge=epikSquareDistance(fract(uv)-.5,epikStudHalfWidth,epikStudCorner);
 return .5+.127*(1.0-smoothstep(-epikStudBevel,epikStudBevel,edge));
}
float epikInletHeight(vec2 uv){
 vec2 p=fract(uv)-.5;
 float outer=epikSquareDistance(p,epikStudHalfWidth,epikStudCorner);
 float inner=epikSquareDistance(p,.20,.04);
 return .5+.035*(1.0-smoothstep(-.012,.012,outer))-.15*(1.0-smoothstep(-.02,.02,inner));
}
vec3 epikSurfaceInk(vec3 color,sampler2D tex,vec2 uv,vec2 cellUv,bool stud,float detail){
 float tone=texture2D(tex,uv).r;
 // Smooth neutral background, colored plastic, and restrained bright edges.
 tone=.5+(tone-.5)*smoothstep(.035,.085,abs(tone-.5));
 float ink=clamp(1.0+(tone-.5)*3.0,.35,1.10);
 if(stud){
  vec2 p=abs(fract(cellUv)-.5);
  float letterArea=1.0-smoothstep(.17,.21,max(p.x,p.y));
  float letterEdge=1.0-smoothstep(.38,.47,tone);
  ink*=1.0-.12*letterArea*letterEdge;
 }
 return color*mix(1.0,ink,detail);
}
vec3 epikSquareInk(vec3 color,sampler2D tex,vec2 atlasUv,vec2 uv,bool stud,float baseShadow){
 vec2 p=fract(uv)-.5;
 float edge=epikSquareDistance(p,epikStudHalfWidth,epikStudCorner);
 float pixel=epikSurfaceFootprint(uv),detail=epikSurfaceDetail(pixel);
 float width=epikStudOutline;
 float aa=max(.002,.5*pixel);
 float outline=1.0-smoothstep(width-aa,width+aa,abs(edge));
 if(!stud){
  float inner=epikSquareDistance(p,.20,.04);
  outline=max(outline,1.0-smoothstep(width-aa,width+aa,abs(inner)));
 }
 return epikSurfaceInk(color,tex,atlasUv,uv,stud,detail)*(1.0-baseShadow)*mix(1.0,.65,outline*detail);
}
float epikStudShadow(vec2 uv,vec3 surfacePosition,vec3 lightDirection){
 vec2 dx=dFdx(uv),dy=dFdy(uv);vec3 sx=dFdx(surfacePosition),sy=dFdy(surfacePosition);
 float det=dx.x*dy.y-dx.y*dy.x;if(abs(det)<1e-10)return 0.0;
 vec3 tu=(sx*dy.y-sy*dx.y)/det,tv=(sy*dx.x-sx*dy.x)/det;
 vec3 n=normalize(cross(sx,sy))*(gl_FrontFacing?1.0:-1.0);
 vec2 l=vec2(dot(normalize(tu),lightDirection),dot(normalize(tv),lightDirection));
 float vertical=max(0.0,dot(n,lightDirection)),horizontal=length(l);
 if(horizontal<.001||vertical<.001)return 0.0;
 vec2 offset=-l/horizontal*min(epikStudShadowLength,.06*horizontal/max(.25,vertical));
 vec2 p=fract(uv)-.5;float t=clamp(dot(p,offset)/max(dot(offset,offset),1e-8),0.0,1.0);
 float shifted=epikSquareDistance(p-t*offset,epikStudHalfWidth,epikStudCorner);
 float pixel=epikSurfaceFootprint(uv);
 float edge=epikSquareDistance(p,epikStudHalfWidth,epikStudCorner),aa=max(.002,.5*pixel);
 return .18*(1.0-smoothstep(-aa,aa,shifted))*smoothstep(-aa,aa,edge)*min(1.0,vertical*2.0)*epikSurfaceDetail(pixel);
}
`;
export function applySurfaceMaterial(material,outline,relief,kind='studs'){
 material.map=outline;material.bumpMap=relief;material.bumpScale=kind==='studs'?.15:.12;
 material.shininess=8;material.specular.setHex(0x151515);
 material.defines={...material.defines};delete material.defines.EPIK_ROUND_STUDS;
 if(kind==='studs')material.defines.EPIK_SQUARE_STUDS=1;else delete material.defines.EPIK_SQUARE_STUDS;
 material.onBeforeCompile=shader=>{
  shader.fragmentShader=surfaceHeightGLSL+shader.fragmentShader
   .replace('#include <map_fragment>',`#ifdef USE_MAP
vec2 epikStudUv=vMapUv*vec2(2.0,4.0);
float epikStudShade=0.0;
#ifdef EPIK_SQUARE_STUDS
#if NUM_DIR_LIGHTS > 0
epikStudShade=epikStudShadow(epikStudUv,-vViewPosition,directionalLights[0].direction);
#endif
diffuseColor.rgb=epikSquareInk(diffuseColor.rgb,map,vMapUv,epikStudUv,true,epikStudShade);
#else
diffuseColor.rgb=epikSquareInk(diffuseColor.rgb,map,vMapUv,epikStudUv,false,0.0);
#endif
#endif`)
   .replace('#include <bumpmap_pars_fragment>',`#ifdef USE_BUMPMAP
uniform sampler2D bumpMap;uniform float bumpScale;
float epikBrickHeight(vec2 uv){
#ifdef EPIK_SQUARE_STUDS
 return epikStudHeight(uv*vec2(2.0,4.0));
#else
 return epikInletHeight(uv*vec2(2.0,4.0));
#endif
}
vec2 dHdxy_fwd(){
 vec2 dx=dFdx(vBumpMapUv),dy=dFdy(vBumpMapUv);float h=epikBrickHeight(vBumpMapUv);
 float detail=epikSurfaceDetail(epikSurfaceFootprint(vBumpMapUv*vec2(2.0,4.0)));
 return bumpScale*detail*vec2(epikBrickHeight(vBumpMapUv+dx)-h,epikBrickHeight(vBumpMapUv+dy)-h);
}
vec3 perturbNormalArb(vec3 surf_pos,vec3 surf_norm,vec2 dHdxy,float faceDirection){
 vec3 sx=dFdx(surf_pos),sy=dFdy(surf_pos),r1=cross(sy,surf_norm),r2=cross(surf_norm,sx);
 float det=dot(sx,r1)*faceDirection;
 return normalize(abs(det)*surf_norm-sign(det)*(dHdxy.x*r1+dHdxy.y*r2));
}
#endif`);
 };
 material.customProgramCacheKey=()=> 'epik-surfaces-filtered-square-5|'+kind;
 material.needsUpdate=true;
 return material;
}
