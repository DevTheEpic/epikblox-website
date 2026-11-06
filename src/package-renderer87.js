const marker='/* Epik experimental packages 87 */\n';
export function patchPackages87(source,game=false){
 if(source.includes(marker))return source;
 if(game){
  for(const token of ['!__isR15&&Oo.source&&zf(Wi,Oo.source','!__isR15&&Oo.ok&&(zf(Ge,Oo.source'])if(!source.includes(token))throw Error('Package game signature changed');
  source=source.replace('!__isR15&&Oo.source&&zf(Wi,Oo.source','Oo.source&&__epikApply87(Wi,Oo.source').replace('!__isR15&&Oo.ok&&(zf(Ge,Oo.source','Oo.ok&&(__epikApply87(Ge,Oo.source');
 }else{
  const token='Q&&rig===u&&Pd(q,Q,{preview:Te,ownedGeometry:ae})';if(!source.includes(token))throw Error('Package preview signature changed');
  source=source.replace(token,'Q&&__epikApply87(q,Q,{preview:Te,ownedGeometry:ae})');
 }
 return marker+'import {applyAvatarPackage as __epikApply87} from "/avatar-package.js?v=89";\n'+source;
}
