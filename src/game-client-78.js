const IMPORT='import {createFallingAccessories as __epikFalling78} from "/death-accessories78.js?v=78";\n';
function endOfFunction(source,start){
 let depth=0,quote=null,escape=false;
 for(let i=start;i<source.length;i++){
  const c=source[i];if(quote){if(escape)escape=false;else if(c==='\\')escape=true;else if(c===quote)quote=null;continue;}
  if(c==='"'||c==="'"||c==='`'){quote=c;continue;}
  if(c==='{')depth++;else if(c==='}'&&--depth===0)return i+1;
 }throw Error('Death function boundary missing');
}
export function patchGameClient78(source){
 if(source.startsWith(IMPORT))return {source,deathAccessoriesReady:true};
 const marker=source.indexOf('"Fallen_"');if(marker<0)throw Error('Death source missing');
 const heads=[...source.slice(0,marker).matchAll(/function ([\w$]+)\(\{scene:[\s\S]{0,200}?\}\)\{/g)];const head=heads.at(-1);
 if(!head)throw Error('Death function missing');
 const end=endOfFunction(source,head.index+head[0].length-1),body=source.slice(head.index,end);
 const copy=/for\(let ([\w$]+) of ([\w$]+)\.children\)!\1\.userData\.avatarAccessory[\s\S]{0,900}?\.add\([\w$]+\)\}\);/g;
 const copies=[...body.matchAll(copy)];if(copies.length!==1)throw Error('Accessory death copy signature mismatch');
 const loop=copies[0][0],clone=/\.material\.map\(([\w$]+)\)/.exec(loop)?.[1],bake=/new [\w$]+\(([\w$]+)\([\w$]+,[\w$]+\),[\w$]+\)/.exec(loop)?.[1];
 if(!clone||!bake||!body.includes('setCollisionGroups(262149)'))throw Error('Body death behavior mismatch');
 const original=body.replace(copy,'').replace('function '+head[1]+'(','function __epikBodyDeath78(');
 const wrapper=`function ${head[1]}(options){const body=__epikBodyDeath78(options),accessories=__epikFalling78(options,${bake},${clone});return {...body,update(dt){body.update(dt);accessories.update(dt)},dispose(){accessories.dispose();body.dispose()}}}`;
 source=source.slice(0,head.index)+original+wrapper+source.slice(end);
 source=source.replace('/game-effects-72.js?v=72','/game-effects-72.js?v=80');
 return {source:IMPORT+source,deathAccessoriesReady:true};
}
