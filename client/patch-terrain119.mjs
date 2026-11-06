const replaceOnce=(source,from,to)=>{if(source.split(from).length!==2)throw Error('Terrain119 boundary changed: '+from);return source.replace(from,to);};
export function patchGameTerrain119(source){
 source=replaceOnce(source,'import {addEpikTerrain111 as __terrain105} from "/terrain111.js";','import {addEpikTerrain119 as __terrain105} from "/terrain119.js";');
 return replaceOnce(source,'if(e.renderProfile==="revival2016")return __terrain105(s,e,t,{createWater:Gy,depthAt:br});','return __terrain105(s,e,t);');
}
export function patchBuildTerrain119(source){
 if(source.includes('addEpikTerrain119 as __terrain119'))throw Error('Terrain119 Build patch already applied');
 return 'import {addEpikTerrain119 as __terrain119} from "/terrain119.js";\n'+replaceOnce(source,'async function fp(s,e,t={}){if(!e)return null;','async function fp(s,e,t={}){if(!e)return null;return __terrain119(s,e,t);');
}
