const IMPORT='import {createBalancedRenderQuality as __epikQuality72,targetFrameRate as __epikFPS72,reflectionFrameRate as __epikReflection72,updateMovementPlayback as __epikMotion72,registerGameRuntime as __epikRuntime72,setGamePlayers as __epikPlayers72} from "/gameplay-72.js?v=72";\nimport {createSpawnBubble as __epikBubble72,updateSpawnBubble as __epikShield72,createRocketExplosion as __epikExplosion72,updateRocketExplosion as __epikBurst72} from "/game-effects-72.js?v=72";\n';
function functionEnd(source,start){
 let depth=0,quote=null,escape=false,body=false;
 for(let i=start;i<source.length;i++){
  const c=source[i];if(quote){if(escape)escape=false;else if(c==='\\')escape=true;else if(c===quote)quote=null;continue;}
  if(c==='"'||c==="'"||c==='`'){quote=c;continue;}
  if(c==='{'){depth++;body=true;}else if(c==='}'&&--depth===0&&body)return i+1;
 }throw Error('Function boundary missing');
}
export function patchGameClient72(source){
 if(source.startsWith(IMPORT))return {source,clientReady:true};
 function once(regex,replace,label){const matches=[...source.matchAll(regex)];if(matches.length!==1)throw Error(label+' signature mismatch ('+matches.length+')');source=source.replace(regex,replace);}
 // The destructured parameter contains braces, so find the function body after
 // the closing parameter list, then use the balanced body range.
 const quality=[...source.matchAll(/function ([\w$]+)\(([\w$]+),\{initial:[\s\S]{0,120}?\}\)\{/g)];
 if(quality.length!==1)throw Error('Quality function signature mismatch');
 const qm=quality[0],qs=qm.index,qe=functionEnd(source,qs+qm[0].length-1);
 if(!source.slice(qs,qe).includes('setPixelRatio'))throw Error('Quality body mismatch');
 source=source.slice(0,qs)+`function ${qm[1]}(renderer,options){return __epikQuality72(renderer,options)}`+source.slice(qe);
 once(/antialias:![\w$]+&&\(devicePixelRatio\|\|1\)<=1,powerPreference:"default"/g,'antialias:true,powerPreference:"high-performance"','Antialiasing');
 once(/maxFPS:([\w$]+)=60,backgroundFPS:/g,'maxFPS:$1=__epikFPS72(),backgroundFPS:','Frame pacing');
 // Both initial terrain and replacement terrain use this same bounded setting.
 const reflections=[...source.matchAll(/reflectionFPS:([\w$]+)\?15:20/g)];
 if(reflections.length<1||reflections.length>3)throw Error('Water reflection signature mismatch');
 source=source.replace(/reflectionFPS:([\w$]+)\?15:20/g,'reflectionFPS:__epikReflection72($1)');
 once(/([\w$]+)\.action&&\1\.action\.setEffectiveTimeScale\(!([\w$]+)\.swimming&&\2\.state==="Walk"\?[\w$]+\.clamp\(\2\.speed\/[\w$]+,\.3,1\.3\):1\),\1\.swimMotion\.beforeAnimation\(\),\1\.dead\|\|\(\1\.transitions\.update\(([\w$]+)\)/g,
  (_,a,s,dt)=>`__epikMotion72(${a},${s},${dt}),${a}.swimMotion.beforeAnimation(),${a}.dead||(${a}.transitions.update(${dt})`,'Local animation');
 once(/([\w$]+)\.setState\(([\w$]+)\.swimming\?"Idle":\2\.state\),\1\.swimMotion\.beforeAnimation\(\),\1\.dead\|\|\(\1\.transitions\.update\(([\w$]+)\)/g,
  (_,a,s,dt)=>`${a}.setState(${s}.swimming?"Idle":${s}.state),__epikMotion72(${a},${s},${dt}),${a}.swimMotion.beforeAnimation(),${a}.dead||(${a}.transitions.update(${dt})`,'Remote animation');
 once(/players\(([\w$]+)\)\{([\w$]+)\.update\(\1\)\}/g,(_,p,list)=>`players(${p}){${list}.update(${p});__epikPlayers72(${p})}`,'Player roster');
 const shieldMarker=source.indexOf('"SpawnForceField"');if(shieldMarker<0)throw Error('Shield source missing');
 const shieldHeads=[...source.slice(0,shieldMarker).matchAll(/function ([\w$]+)\(([\w$]+),([\w$]+)\)\{/g)];const sm=shieldHeads.at(-1);
 if(!sm)throw Error('Shield boundary missing');const se=functionEnd(source,sm.index+sm[0].length-1),original=source.slice(sm.index,se);
 if(!original.includes('outlines:')||!original.includes('Float64Array')||original.length>4000)throw Error('Shield body mismatch');
 source=source.slice(0,sm.index)+`function ${sm[1]}(model,parts){return __epikBubble72(model,parts)}`+source.slice(se);
 once(/([\w$]+)\.shield\.material\.color\.setHSL\(([\w$]+)\*\.8%1,1,\.5\),\1\.shield\.material\.opacity=\.65\+\.35\*Math\.abs\(Math\.sin\(\2\*9\)\)/g,(_,e,t)=>`__epikShield72(${e}.shield,${t},${e}.protected)`,'Shield animation');
 once(/let ([\w$]+)=([\w$]+)\.clone\(\),([\w$]+)=new [\w$]+\(([\w$]+),\1\);\3\.position\.fromArray\(([\w$]+)\.p\),([\w$]+)\.add\(\3\),([\w$]+)\.push\(\{mesh:\3,age:0,radius:\5\.radius\}\)/g,
  (_,material,old,mesh,geometry,data,scene,flashes)=>`let ${mesh}=__epikExplosion72(${data}.p);${scene}.add(${mesh}),${flashes}.push({mesh:${mesh},age:0,radius:${data}.radius})`,'Explosion spawn');
 once(/for\(let ([\w$]+)=([\w$]+)\.length-1;\1>=0;\1--\)\{let ([\w$]+)=\2\[\1\];\3\.age\+=([\w$]+),\3\.mesh\.scale\.setScalar\(Math\.max\(\.1,\3\.radius\*Math\.min\(1,\3\.age\/\.18\)\)\),\3\.mesh\.material\.opacity=\.7\*Math\.max\(0,1-\3\.age\/\.4\),\3\.age>\.4&&\(\3\.mesh\.removeFromParent\(\),\3\.mesh\.material\.dispose\(\),\2\.splice\(\1,1\)\)\}/g,
  (_,i,list,e,dt)=>`for(let ${i}=${list}.length-1;${i}>=0;${i}--){if(__epikBurst72(${list}[${i}],${dt}))${list}.splice(${i},1)}`,'Explosion lifetime');
 once(/export\{([\w$]+) as startGame\};\s*$/g,(_,fn)=>`async function __epikStart72(...args){return __epikRuntime72(await ${fn}(...args))}export{__epikStart72 as startGame};`,'Game runtime bridge');
 return {source:IMPORT+source,clientReady:true};
}
