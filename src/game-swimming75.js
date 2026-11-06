// The 2017 R6 Animate script selects Running for any positive swimming speed,
// Standing otherwise. Epikblox names those existing original clips Walk/Idle.
// This is animation state only; it does not replace authoritative water physics.
export function patchSwimming75(source){
 const marker='/* Epik R6 swimming 75 */\n';
 if(source.startsWith(marker))return {source,swimmingReady:true};
 const pose=/([\w$]+)\.setState\(([\w$]+)\.swimming\?"Idle":\2\.state\)/g;
 const blend=/([\w$]+)\.swimMotion\.update\(([\w$]+),([\w$]+)\.swimming,\3\.speed,!!\1\.equipped\)/g;
 if([...source.matchAll(pose)].length!==2||[...source.matchAll(blend)].length!==2)throw Error('Swimming animation signature changed');
 source=source.replace(pose,(_,actor,state)=>`${actor}.setState(${state}.swimming?(${state}.speed>0?"Walk":"Idle"):${state}.state)`);
 source=source.replace(blend,(_,actor,dt,state)=>`${actor}.swimMotion.update(${dt},false,${state}.speed,!!${actor}.equipped)`);
 return {source:marker+source,swimmingReady:true};
}
