import {patchAvatarSurfaces89} from './avatar-fixes89.js';
import {patchPackages87} from './package-renderer87.js';
import {patchAvatarPreview85,patchCharacterClient85} from './avatar-rig-client85.js';
import {patchAvatarSurfaces86} from './avatar-fixes86.js';
// Extend the current deployed renderer; preserve its package/texture fixes.
export function patchAvatarPreview75(source){
 const marker='/* Epik avatar view 81 */\n';
 if(source.startsWith(marker))return source;
 const name=/([\w$]+) as createAvatarPreview/.exec(source)?.[1];
 if(!name)throw Error('Preview export signature changed');
 const start=source.lastIndexOf('async function '+name+'(');
 if(start<0)throw Error('Preview boundary changed');
 let body=source.slice(start);
 const controls=/\blet ([\w$]+)=[\w$]+\?new [\w$]+\([\w$]+,[\w$]+\):null,/g;
 const template=/(?:let|var|const) [\w$]+=[\w$]+\(([\w$]+)\.scene\),/g;
 const animation=/function [\w$]+\(\)\{return [\w$]+&&[\w$]+&&!document\.hidden&&\(![\w$]+\|\|([\w$]+)\)\}/g;
 const api=/get model\(\)\{return ([\w$]+)\},get parts\(\)\{return ([\w$]+)\},renderer:([\w$]+),appearanceReady:/g;
 const one=(re,label)=>{const found=[...body.matchAll(re)];if(found.length!==1)throw Error('Preview '+label+' signature changed');return found[0];};
 const c=one(controls,'controls')[1],t=one(template,'template')[1],a=one(animation,'loop')[1],m=one(api,'api');
 const rendered=one(new RegExp(m[3].replace(/\$/g,'\\$')+'\\.render\\(([\\w$]+),([\\w$]+)\\)','g'),'scene'),scene=rendered[1],camera=rendered[2];
 const frame=one(/function ([\w$]+)\(([\w$]+)="full",([\w$]+)=!0\)\{/g,'frame');
 const dimensions=one(/([\w$]+)=Math\.max\(1,[\w$]+\),([\w$]+)=Math\.max\(1,[\w$]+\),[\w$]+\.setSize/g,'size');
 body=body.replace(frame[0],frame[0]+`if(${camera}.isPerspectiveCamera){${camera}.aspect=${dimensions[1]}/${dimensions[2]};${camera}.updateProjectionMatrix();return;}`);
 body=body.replace(m[0],m[0].replace('appearanceReady:',`controls:${c},scene:${scene},get camera(){return ${camera}},setCamera(next){${camera}=next;if(${c})${c}.object=next;this.resize();this.setLocked(true)},animations:${t}.animations,setAnimating(value){${a}=!!value;this.setLocked(true)},appearanceReady:`));
 return marker+source.slice(0,start)+body;
}

export function patchCharacterClient75(source){
 const re=/(import\s*\{[^}]*\bcreateAvatarPreview\b[^}]*\}\s*from\s*)(['"])\/avatar-preview\.js(?:\?[^'"]*)?\2/g;
 if([...source.matchAll(re)].length!==1)throw Error('Character preview import changed');
 return source.replace(re,'$1"/avatar-mode75.js?v=81"');
}

const paths=new Set(['/avatar-preview.js','/pages/character.js','/new/client/pages/character.js']);
const caches=new WeakMap();
export async function handleAvatarView75(request,env){
 const path=new URL(request.url).pathname;
 if(!paths.has(path))return null;
 if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
 let cache=caches.get(env.ASSETS);if(!cache){cache=new Map();caches.set(env.ASSETS,cache);}
 if(!cache.has(path))cache.set(path,(async()=>{
  const response=await env.ASSETS.fetch(new Request(new URL(path,request.url)));
  if(!response.ok)throw Error('Avatar source unavailable');
  const text=await response.text();
  return path==='/avatar-preview.js'?patchAvatarSurfaces89(patchPackages87(patchAvatarSurfaces86(patchAvatarPreview85(patchAvatarPreview75(text))))):patchCharacterClient85(patchCharacterClient75(text)).replace('/avatar-mode75.js?v=85','/avatar-mode75.js?v=86');
 })().catch(error=>{cache.delete(path);throw error;}));
 try{const body=await cache.get(path);return new Response(request.method==='HEAD'?null:body,{headers:{'Content-Type':'application/javascript; charset=utf-8','Cache-Control':'no-cache','X-Epik-Avatar-View':'86'}});}
 catch(error){console.error(error.message);return env.ASSETS.fetch(request);}
}
