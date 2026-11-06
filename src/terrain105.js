const MARKER='/* Epik revival terrain 105 */';
export function patchTerrain105(source){
 if(source.startsWith(MARKER))return source;
 const anchor='async function Uf(s,e,t={}){if(!e)return null;';
 if(source.split(anchor).length!==2)throw Error('Terrain105 renderer boundary changed');
 return MARKER+'\nimport {addRevivalTerrain105 as __terrain105} from "/terrain105.js?v=105";\n'+source.replace(anchor,anchor+'if(e.renderProfile==="revival2016")return __terrain105(s,e,t,{createWater:Gy,depthAt:br});');
}
