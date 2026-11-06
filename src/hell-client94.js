const marker='/* Epik private maze input 94 */\n';
export function patchHellClient94(source){
 if(source.includes(marker))return source;
 const one=(needle,replacement)=>{if(source.split(needle).length!==2)throw Error('Maze94 input signature changed: '+needle.slice(0,45));source=source.replace(needle,replacement);};
 one('return{scene:m,skyScene:x,renderer:_','return{setHorrorInput94(value){T.__epikPocket94=!!value;Y();w?.release();M.enabled=!value&&!Qn;if(value&&document.pointerLockElement)document.exitPointerLock?.();},scene:m,skyScene:x,renderer:_');
 one('N.sample(ee),wi+=ee','N.sample(ee),T.__epikPocket94&&Y(),wi+=ee');
 one('(Qn||$t||ce.dead)&&(tt.lookYaw=void 0','(T.__epikPocket94||Qn||$t||ce.dead)&&(tt.lookYaw=void 0');
 one('function gn(O){if(ce.dead||!q||$t||Qn)return','function gn(O){if(T.__epikPocket94||ce.dead||!q||$t||Qn)return');
 source=source.replaceAll('M.enabled=!Qn&&s.cameraEnabled?.()!==!1','M.enabled=!T.__epikPocket94&&!Qn&&s.cameraEnabled?.()!==!1');
 return marker+source;
}
