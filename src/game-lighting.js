import {patchSun99} from './sun99.js';
import {patchCamera100} from './camera100.js';
import {patchHumanoid104} from './humanoid104.js';
import {patchTerrain105} from './terrain105.js';
import {patchTerrain106} from './terrain106.js';
import {patchHellClient94} from './hell-client94.js';
import {patchScreenClient93} from './screen-client93.js';
import {patchMotion92} from './motion92.js';
import {patchGraphics91} from './graphics91.js';
import {patchWorldSurfaces90} from './surfaces90.js';
import {patchAvatarSurfaces89} from './avatar-fixes89.js';
import {patchToolGrips88} from './body-fixes88.js';
import {patchPackages87} from './package-renderer87.js';
import {patchGameHealth86} from './game-health86.js';
import {patchGameAvatar86} from './avatar-fixes86.js';
import {patchGameClient85} from './avatar-rig-client85.js';
// Apply the lighting module to the deployed game bundle without replacing the
// rest of that newer bundle with an older recovered source build.
import {patchGamePhysics} from './game-physics.js';
import {patchGameClient73} from './game-client-73.js';
import {patchGameClient72} from './game-client-72.js';
import {patchSwimming75} from './game-swimming75.js';
import {patchGameClient78} from './game-client-78.js';
export const LIGHTING_REVISION=66;
const IMPORT='import {installCharacterShadows as __epikGlobalShadows66} from "/global-shadows.js?v=66";\n';
const MARKER='|epik-black-character-shadow-1';

export function patchGameLighting(source){
 if(source.startsWith(IMPORT))return {source,patched:true};
 if(source.split(MARKER).length!==2)throw Error('Lighting source signature mismatch');
 const marker=source.indexOf(MARKER);
 // These boundaries identify just the original small shadow installer. Names
 // are captured because minification renames them between builds.
 const head=/function ([\w$]+)\(([\w$]+),([\w$]+)\)\{(?:let|var|const) [\w$]+=new WeakSet,[\w$]+=new WeakMap,[\w$]+=new WeakMap,[\w$]+=new WeakSet;/g;
 const candidates=[...source.slice(Math.max(0,marker-2000),marker).matchAll(head)];
 if(candidates.length!==1)throw Error('Lighting function boundary mismatch');
 const start=Math.max(0,marker-2000)+candidates[0].index;
 const tail=/for\((?:let|const|var) ([\w$]+) of ([\w$]+)\.children\)([\w$]+)\(\1,[\w$]+,[\w$]+,[\w$]+\)\}\3\(([\w$]+)\)\}/;
 const match=tail.exec(source.slice(marker,marker+3000));
 if(!match||match[4]!==candidates[0][2])throw Error('Lighting traversal boundary mismatch');
 const end=marker+match.index+match[0].length,original=source.slice(start,end);
 if(!original.includes('gl_FragColor.rgb *= getShadowMask();')||
    !/\.castShadow=[\w$]+&&[\w$]+\.get\(/.test(original)||
    !/\.receiveShadow=[\w$]+&&![\w$]+&&[\w$]+\.get\(/.test(original)||
    original.split('worldShadowReceiver').length!==3||original.split('avatarCharacter').length!==3)throw Error('Lighting behavior signature mismatch');
 const [,name,scene,character]=candidates[0];
 const replacement=`function ${name}(${scene},${character}){return __epikGlobalShadows66(${scene},${character})}`;
 return {source:IMPORT+source.slice(0,start)+replacement+source.slice(end),patched:true,removedBytes:end-start};
}

const bundles=new WeakMap();
function currentBundle(env,origin){
 if(!bundles.has(env.ASSETS))bundles.set(env.ASSETS,(async()=>{
  const asset=await env.ASSETS.fetch(new Request(new URL('/game.js',origin)));
  if(!asset.ok)throw Error('Game asset unavailable');
  const original=await asset.text(),lighting=patchGameLighting(original);
  let patched={source:lighting.source,physicsReady:false};
  try{patched={...patchGamePhysics(lighting.source),physicsReady:true};}catch(error){console.error('Physics initialization failed:',error.message);}
  try{patched={...patched,...patchGameClient72(patched.source)};}catch(error){console.error('Client initialization failed:',error.message);}
  try{patched={...patched,...patchGameClient73(patched.source)};}catch(error){console.error('Console initialization failed:',error.message);}
  try{patched={...patched,...patchSwimming75(patched.source)};}catch(error){console.error('Swimming animation initialization failed:',error.message);}
  try{patched={...patched,...patchGameClient78(patched.source)};}catch(error){console.error('Accessory death initialization failed:',error.message);}
  try{patched={...patched,...patchGameClient85(patched.source)};}catch(error){console.error('R15 initialization failed:',error.message);}
  try{patched={...patched,...patchGameHealth86(patched.source)};}catch(error){console.error('Health display initialization failed:',error.message);}
  try{patched={...patched,...patchGameAvatar86(patched.source)};}catch(error){console.error('R15 appearance initialization failed:',error.message);}
  try{patched.source=patchPackages87(patched.source,true);patched.source=patchAvatarSurfaces89(patchToolGrips88(patched.source));patched.packagesReady=true;patched.source=patchWorldSurfaces90(patched.source);patched.surfacesReady=true;patched.source=patchGraphics91(patched.source);patched.graphicsReady=true;patched.source=patchMotion92(patched.source);patched.motionReady=true;patched.source=patchScreenClient93(patched.source);patched.screenReady=true;patched.source=patchHellClient94(patched.source);patched.hellReady=true;}catch(error){console.error("Package initialization failed:",error.message);}
  try{patched.source=patchSun99(patched.source);patched.sun99Ready=true;}catch(error){console.error('Sun initialization failed:',error.message);}
  try{patched.source=patchCamera100(patched.source);patched.camera100Ready=true;}catch(error){console.error('Camera initialization failed:',error.message);}
  try{patched.source=patchHumanoid104(patched.source);patched.humanoid104Ready=true;}catch(error){console.error('Humanoid initialization failed:',error.message);}
  try{patched.source=patchTerrain105(patched.source);patched.terrain105Ready=true;}catch(error){console.error('Terrain105 initialization failed:',error.message);}
  try{patched.source=patchTerrain106(patched.source);patched.terrain106Ready=true;}catch(error){console.error('Terrain106 initialization failed:',error.message);}
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(patched.source));
  const etag='"client86-'+Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')+'"';
  return {...lighting,...patched,etag,originalBytes:new TextEncoder().encode(original).length};
 })().catch(error=>{bundles.delete(env.ASSETS);throw error;}));
 return bundles.get(env.ASSETS);
}

export async function handleGameLighting(request,env){
 const url=new URL(request.url);
 if(url.pathname!=='/game.js'&&url.pathname!=='/api/client-lighting')return null;
 if(!['GET','HEAD'].includes(request.method))return new Response('Method not allowed',{status:405,headers:{Allow:'GET, HEAD'}});
 try{
  const bundle=await currentBundle(env,url);
  if(url.pathname==='/api/client-lighting')return Response.json({revision:LIGHTING_REVISION,ready:true,terrainRevision:106,terrainReady:!!bundle.terrain106Ready,humanoidRevision:104,humanoidReady:!!bundle.humanoid104Ready,camera100Ready:!!bundle.camera100Ready,sunDiameter:bundle.camera100Ready?7.2:3.6,sun99Ready:!!bundle.sun99Ready,hellPersistenceRevision:98,graphicsRevision:91,graphicsReady:!!bundle.graphicsReady,animationsRevision:93,screenEffectsRevision:94,horrorRevision:94,horrorReady:!!bundle.hellReady,screenEffectsReady:!!bundle.screenReady,animationsReady:!!bundle.motionReady,bodiesRevision:90,surfacesRevision:102,daytimeSkyRevision:101,surfacesReady:!!bundle.surfacesReady,bodiesReady:!!bundle.packagesReady,healthRevision:86,healthReady:!!bundle.healthReady,r15FixesRevision:86,r15FixesReady:!!bundle.r15FixesReady,r15Revision:85,r15Ready:!!bundle.r15Ready,physicsRevision:71,physicsReady:bundle.physicsReady,clientRevision:72,clientReady:!!bundle.clientReady,consoleRevision:73,consoleReady:!!bundle.consoleReady,swimmingRevision:75,swimmingReady:!!bundle.swimmingReady,deathAccessoriesRevision:78,deathAccessoriesReady:!!bundle.deathAccessoriesReady,gameFontReplacements:bundle.fontReplacements||0,globalShadows:true,shadowStrength:.7,originalBytes:bundle.originalBytes,removedBytes:bundle.removedBytes},{headers:{'Cache-Control':'no-store'}});
  const headers={'Content-Type':'application/javascript; charset=utf-8','Cache-Control':'public, max-age=0, must-revalidate','ETag':bundle.etag,'X-Epik-Lighting':'66','X-Content-Type-Options':'nosniff'};
  if(request.headers.get('if-none-match')===bundle.etag)return new Response(null,{status:304,headers});
  return new Response(request.method==='HEAD'?null:bundle.source,{headers});
 }catch(error){
  console.error('Lighting initialization failed:',error.message);
  if(url.pathname==='/api/client-lighting')return Response.json({revision:LIGHTING_REVISION,ready:false},{status:503,headers:{'Cache-Control':'no-store'}});
  // A future unrelated game build must still load if it changes the signature.
  return env.ASSETS.fetch(request);
 }
}
