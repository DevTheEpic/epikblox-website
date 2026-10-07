// One cell is one stud. Draw its edges analytically: mipmapped atlas outlines
// otherwise disappear on distant baseplates. Inlets retain the original atlas.
export const STUD_PROFILE=Object.freeze({radius:.315,outline:.018,bevel:.012,shadowLength:.11});
export const surfaceHeightGLSL=`
const float epikStudRadius=${STUD_PROFILE.radius};
const float epikStudOutline=${STUD_PROFILE.outline};
const float epikStudBevel=${STUD_PROFILE.bevel};
const float epikStudShadowLength=${STUD_PROFILE.shadowLength};
float epikBoxDistance(vec2 p,vec2 size){
 vec2 d=abs(p)-size;return length(max(d,0.0))+min(max(d.x,d.y),0.0);
}
float epikOvalDistance(vec2 p,vec2 size){return (length(p/size)-1.0)*min(size.x,size.y);}
float epikStudLetter(vec2 p){
 // Small, slightly slanted raised B, with two open counters.
 p.x-=.16*p.y;
 float stem=epikBoxDistance(p-vec2(-.073,0.0),vec2(.022,.151));
 float bowls=min(epikOvalDistance(p-vec2(-.005,.074),vec2(.095,.078)),epikOvalDistance(p-vec2(.003,-.069),vec2(.104,.087)));
 float holes=min(epikOvalDistance(p-vec2(-.007,.074),vec2(.043,.035)),epikOvalDistance(p-vec2(.001,-.069),vec2(.051,.039)));
 return max(min(stem,bowls),-holes);
}
float epikStudHeight(vec2 uv){
 vec2 p=fract(uv)-.5;float edge=length(p)-epikStudRadius;
 float top=1.0-smoothstep(-epikStudBevel,epikStudBevel,edge);
 float letter=1.0-smoothstep(-.006,.006,epikStudLetter(p));
 return .5+top*(.127+.025*letter);
}
vec3 epikStudInk(vec3 color,vec2 uv,float baseShadow){
 vec2 p=fract(uv)-.5;
 float circle=length(p)-epikStudRadius,letter=epikStudLetter(p);
 // Keep an approximately one-pixel edge at distance; never cull by range.
 float pixel=max(length(dFdx(uv)),length(dFdy(uv)));
 float width=max(epikStudOutline,min(.045,.5*pixel));
 float aa=max(.002,.55*fwidth(circle));
 float ring=1.0-smoothstep(width-aa,width+aa,abs(circle));
 float letterAA=max(.002,.55*fwidth(letter));
 float lettering=1.0-smoothstep(width*.65-letterAA,width*.65+letterAA,abs(letter));
 lettering*=1.0-smoothstep(.1,.25,pixel);
 return color*(1.0-baseShadow)*mix(1.0,.38,max(ring,lettering));
}
float epikStudShadow(vec2 uv,vec3 surfacePosition,vec3 lightDirection){
 vec2 dx=dFdx(uv),dy=dFdy(uv);vec3 sx=dFdx(surfacePosition),sy=dFdy(surfacePosition);
 float det=dx.x*dy.y-dx.y*dy.x;if(abs(det)<1e-10)return 0.0;
 vec3 tu=(sx*dy.y-sy*dx.y)/det,tv=(sy*dx.x-sx*dy.x)/det;
 vec3 n=normalize(cross(sx,sy))*(gl_FrontFacing?1.0:-1.0);
 vec2 l=vec2(dot(normalize(tu),lightDirection),dot(normalize(tv),lightDirection));
 float vertical=max(0.0,dot(n,lightDirection)),horizontal=length(l);
 if(horizontal<.001||vertical<.001)return 0.0;
 // A short extrusion at the base, capped inside its own cell even at sunset.
 vec2 offset=-l/horizontal*min(epikStudShadowLength,.06*horizontal/max(.25,vertical));
 vec2 p=fract(uv)-.5;
 float t=clamp(dot(p,offset)/max(dot(offset,offset),1e-8),0.0,1.0);
 float capsule=length(p-t*offset)-epikStudRadius,circle=length(p)-epikStudRadius;
 float aa=max(.002,.55*fwidth(circle));
 return .24*(1.0-smoothstep(-aa,aa,capsule))*smoothstep(-aa,aa,circle)*min(1.0,vertical*2.0);
}
// Quantized plateaus discard grain in the legacy inlet relief.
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
export function applySurfaceMaterial(material,outline,relief,kind='studs'){
 material.map=outline;material.bumpMap=relief;material.bumpScale=kind==='studs'?.55:.12;
 if(kind==='studs')material.defines={...material.defines,EPIK_ROUND_STUDS:1};
 material.onBeforeCompile=shader=>{
  shader.fragmentShader=surfaceHeightGLSL+shader.fragmentShader
   .replace('#include <map_fragment>',`#ifdef USE_MAP
#ifdef EPIK_ROUND_STUDS
vec2 epikStudUv=vMapUv*vec2(2.0,4.0);
float epikStudShade=0.0;
#if NUM_DIR_LIGHTS > 0
epikStudShade=epikStudShadow(epikStudUv,-vViewPosition,directionalLights[0].direction);
#endif
diffuseColor.rgb=epikStudInk(diffuseColor.rgb,epikStudUv,epikStudShade);
#else
diffuseColor.rgb=epikSurfaceInk(diffuseColor.rgb,map,vMapUv);
#endif
#endif`)
   .replace('#include <bumpmap_pars_fragment>',`#ifdef USE_BUMPMAP
uniform sampler2D bumpMap;uniform float bumpScale;
float epikBrickHeight(vec2 uv){
#ifdef EPIK_ROUND_STUDS
 return epikStudHeight(uv*vec2(2.0,4.0));
#else
 return epikSurfaceHeight(bumpMap,uv);
#endif
}
vec2 dHdxy_fwd(){
 vec2 dx=dFdx(vBumpMapUv),dy=dFdy(vBumpMapUv);
 float h=epikBrickHeight(vBumpMapUv);
 return bumpScale*vec2(epikBrickHeight(vBumpMapUv+dx)-h,epikBrickHeight(vBumpMapUv+dy)-h);
}
vec3 perturbNormalArb(vec3 surf_pos,vec3 surf_norm,vec2 dHdxy,float faceDirection){
 // Heights are in world units; preserve the pixel's physical surface span.
 vec3 sx=dFdx(surf_pos),sy=dFdy(surf_pos);
 vec3 r1=cross(sy,surf_norm),r2=cross(surf_norm,sx);
 float det=dot(sx,r1)*faceDirection;
 return normalize(abs(det)*surf_norm-sign(det)*(dHdxy.x*r1+dHdxy.y*r2));
}
#endif`);
 };
 material.customProgramCacheKey=()=> 'epik-surfaces-clear-studs-2|'+kind;
 material.needsUpdate=true;
 return material;
}
