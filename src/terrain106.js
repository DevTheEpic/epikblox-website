export function patchTerrain106(source){
 if(source.includes('from "/terrain106.js?v=106"'))return source;
 const from='import {addRevivalTerrain105 as __terrain105} from "/terrain105.js?v=105";';
 if(source.split(from).length!==2)throw Error('Terrain106 adapter boundary changed');
 return source.replace(from,'import {addRevivalTerrain106 as __terrain105} from "/terrain106.js?v=106";');
}
