const marker='/* Epik smooth avatar surfaces 89 */\n';
export function patchAvatarSurfaces89(source){
 if(source.includes(marker))return source;
 const remove=(start,end,signature)=>{const a=source.indexOf(start),b=source.indexOf(end,a);if(a<0||b<=a||source.indexOf(start,a+start.length)>=0||!source.slice(a,b).includes(signature))throw Error('Avatar surface signature changed: '+signature);source=source.slice(0,a)+source.slice(b);};
 remove('\nif (abs(vEpikBodyNormal.y) > .5','\n`).replace(', 'specularStrength=0.0');
 remove('\nif (abs(en.y) > 0.5 && abs(ep.y) > 0.35)', '\nif (epikBottomOn', 'epikSurfaceColor(diffuseColor.rgb,epikStud,suv)');
 return marker+source.replaceAll('/img/Surfaces.png?v=8','/img/Surfaces-E101.png?v=101').replaceAll('epik-avatar-integrated-86','epik-avatar-integrated-89');
}
