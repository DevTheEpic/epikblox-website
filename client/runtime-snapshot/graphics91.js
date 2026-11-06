// Each manual quality level has explicit costs; automatic mode selects the same profiles.
export const GRAPHICS_TIERS=Object.freeze([
 [16,512,10,0,0,.85],[20,512,12,0,0,.90],[24,512,15,0,0,.95],
 [28,1024,15,0,0,1],[32,1024,20,6,256,1],[48,2048,24,10,384,1],
 [72,2048,30,15,512,1],[112,4096,30,20,768,1],[176,4096,45,30,1024,1],[256,4096,60,60,1536,1]
].map((v,i)=>Object.freeze({level:i+1,shadowHalf:v[0],shadowSize:v[1],shadowFPS:v[2],reflectionFPS:v[3],reflectionSize:v[4],scale:v[5],studRelief:i>=3,reflections:i>=4,advancedLighting:i>=7,sunRays:i>=8,raySamples:i===9?48:24})));
const profiles=new WeakMap();
export const graphicsProfile=renderer=>profiles.get(renderer)||GRAPHICS_TIERS[4];
export function assignGraphicsProfile(renderer,level){const p=GRAPHICS_TIERS[Math.max(0,Math.min(9,Math.round(level)-1))];profiles.set(renderer,p);return p;}
export function shadowProfile(profile,maxSize=4096){const half=profile.shadowHalf,size=Math.min(profile.shadowSize,maxSize),offset=142+(half-32)*2,far=Math.ceil(offset*2+16),texel=2*half/size;return {half,size,offset,far,texel,bias:-.0002*300/far,normalBias:.025*Math.max(1,texel/(64/2048))};}
export function movementState(state){return state.swimming?(state.speed>.2?'Swim':'SwimIdle'):state.state==='Walk'?(state.speed>10?'Run':'Walk'):state.state;}

const originals=new WeakMap();
export function setSurfaceQuality(material,profile){
 if(!material?.userData?.surfaceKind)return;
 if(!originals.has(material))originals.set(material,{normalMap:material.normalMap,shininess:material.shininess,specular:material.specular?.clone()});
 const original=originals.get(material),normal=profile.studRelief?original.normalMap:null;
 if(material.normalMap!==normal){material.normalMap=normal;material.needsUpdate=true;}
 material.shininess=profile.studRelief?original.shininess:0;
 if(original.specular)profile.studRelief?material.specular.copy(original.specular):material.specular.setHex(0);
}
