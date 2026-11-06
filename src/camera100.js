const IMPORT='import {attachRightDrag100 as __rightDrag100} from "/right-drag100.js?v=100";\n';
export const SUN_DIAMETER100=7.2;
export function patchCamera100(source){
 if(source.startsWith(IMPORT))return source;
 const start=source.indexOf('function k0('),end=source.indexOf('function F0(',start);
 if(start<0||end<0||source.indexOf('function k0(',start+1)!==-1)throw Error('Right-drag camera boundary changed');
 const original=source.slice(start,end);
 if(!original.includes('pointerlockchange')||!original.includes('mousemove')||!original.includes('stopImmediatePropagation')||original.length>5000)throw Error('Right-drag behavior signature changed');
 source=source.slice(0,start)+'function k0(canvas,camera,controls,options){return __rightDrag100(canvas,camera,controls,options)}'+source.slice(end);
 // An inactive Hell heartbeat also calls this setter. Repeating false must
 // not clear movement or release a normal RMB/shift-lock camera gesture.
 const gate='setHorrorInput94(value){T.__epikPocket94=!!value;Y();';
 if(source.split(gate).length!==2)throw Error('Pocket-world input signature changed');
 source=source.replace(gate,'setHorrorInput94(value){value=!!value;if(!!T.__epikPocket94===value)return;T.__epikPocket94=value;Y();');
 const sun='g=y(null,3.6,!1,l)';if(source.split(sun).length!==2)throw Error('Sun100 signature changed');
 return IMPORT+source.replace(sun,`g=y(null,${SUN_DIAMETER100},!1,l)`);
}
