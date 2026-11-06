const SURFACE_MARKER='/* Epik original R15 clothing 86 */\n';
function once(source,needle,replacement){if(source.split(needle).length!==2)throw Error('R15 fix signature changed: '+needle.slice(0,80));return source.replace(needle,replacement);}
export function patchAvatarSurfaces86(source){
 if(source.includes(SURFACE_MARKER))return source;
 source=once(source,'attribute vec3 epikBodyNormal;','attribute vec3 epikBodyNormal;\nattribute vec3 _epikclothinguv;');
 if(source.split('varying vec3 vEpikBodyNormal;').length!==3)throw Error('R15 shader declarations changed');
 source=source.replaceAll('varying vec3 vEpikBodyNormal;','varying vec3 vEpikBodyNormal;\nvarying vec3 vEpikClothingUV;');
 source=once(source,'vEpikBodyNormal = epikBodyNormal;','vEpikBodyNormal = epikBodyNormal;\nvEpikClothingUV = _epikclothinguv;');
 source=once(source,'vec4 epikCloth(sampler2D tex, vec3 p, vec3 n) {','vec4 epikCloth(sampler2D tex, vec3 p, vec3 n) {\n  if(vEpikClothingUV.z > 0.5) return texture2D(tex,vEpikClothingUV.xy);');
 const attr=/([\w$]+)\.setAttribute\("epikBodyNormal",new ([\w$]+)\(([\w$]+),3\)\)/g;
 if([...source.matchAll(attr)].length!==1)throw Error('R15 geometry preparation changed');
 source=source.replace(attr,(_,g,A,n)=>`${g}.setAttribute("epikBodyNormal",new ${A}(${n},3)),${g}.attributes._epikclothinguv||${g}.setAttribute("_epikclothinguv",new ${A}(new Float32Array(${n}.length),3))`);
 return SURFACE_MARKER+source.replaceAll('Avatar-R15.glb?v=85','Avatar-R15.glb?v=86').replaceAll('epik-avatar-integrated-13','epik-avatar-integrated-86');
}
export function patchGameAvatar86(source){
 if(source.includes('/* Epik R15 breakup 86 */'))return {source,r15FixesReady:true};
 source=patchAvatarSurfaces86(source).replace('/safechat.js?v=73','/safechat.js?v=86');
 const cursorStart=source.indexOf('qa=Object.freeze({arrow:{src:"data:image/png;base64,'),cursorEnd=source.indexOf(';var Fd=Object.freeze(',cursorStart);
 if(cursorStart<0||cursorEnd<=cursorStart)throw Error('Game cursor atlas changed');
 const cursor=source.slice(cursorStart,cursorEnd);
 if(!['gun:{src:','wait:{src:','locked:{src:'].every(s=>cursor.includes(s)))throw Error('Game cursor states changed');
 const art=Object.fromEntries(['arrow','gun','wait','locked'].map(name=>[name,{src:'/assets/cursors-86/'+name+'.svg',size:32,hotspot:name==='arrow'?5:16}]));
 source=source.slice(0,cursorStart)+'qa=Object.freeze('+JSON.stringify(art)+')'+source.slice(cursorEnd);
 const start=source.indexOf('function __epikBodyDeath78('),end=source.indexOf('function gy(',start);
 if(start<0||end<=start)throw Error('R15 death boundary changed');
 let body=source.slice(start,end);
 body=once(body,'let u=0;for(let[h,d]of Object.entries(u1)){let f=t.parts[h];if(!f)continue;','let u=0;const __parts=__epikDeathParts86(t);try{for(let[h,d,f,__surface]of __parts.entries){');
 body=once(body,'new et(x,jg(f))','new et(x,jg(__surface))');
 body=once(body,'}return{items:c,','}}finally{__parts.dispose()}return{items:c,');
 source=source.slice(0,start)+body+source.slice(end);
 return {source:'/* Epik R15 breakup 86 */\nimport {deathParts as __epikDeathParts86} from "/r15-breakup86.js?v=86";\n'+source,r15FixesReady:true};
}
