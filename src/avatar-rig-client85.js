// Bounded adapters keep the deployed renderer's newer fixes intact.
const marker='/* Epik R15 85 */\n';
function once(source,needle,value){if(source.split(needle).length!==2)throw Error('R15 renderer signature changed: '+needle.slice(0,65));return source.replace(needle,value);}
export function patchAvatarPreview85(source){
 if(source.startsWith(marker))return source;
 source=once(source,'async function jb(i,','let __epikR15Preview;function __epikLoadR15(){return __epikR15Preview||=(Ln("/assets/avatar/r15/Avatar-R15.glb?v=93").then(bytes=>new Qn().parseAsync(bytes,"/assets/avatar/r15/")).catch(error=>{__epikR15Preview=null;throw error}))}async function jb(i,');
 source=once(source,'async function m(Q=null,Te=!1){let V=Oa(u.scene)','async function m(Q=null,Te=!1,rig=u){let V=Oa(rig.scene)');
 source=once(source,'let Pe={model:V,parts:q,override:le,geometries:ae,materials:fe}','let Pe={model:V,parts:q,override:le,geometries:ae,materials:fe,animations:rig.animations}');
 source=once(source,'Q&&Pd(q,Q,{preview:Te,ownedGeometry:ae})','Q&&rig===u&&Pd(q,Q,{preview:Te,ownedGeometry:ae})');
 source=once(source,'fe=await m(q.source,ae);','fe=await m(q.source,ae,!ae&&Q.equipped?.includes("a8810002-0000-4000-8000-000000000002")&&Q.playerId===4&&String(Q.username).toLowerCase()==="bustus"?await __epikLoadR15():u);');
 source=once(source,'animations:u.animations,','get animations(){return _?.animations||u.animations},');
 return marker+source.replaceAll('/src/Avatar-2008.glb','/src/Avatar-2008.glb?v=93');
}
export function patchCharacterClient85(source){
 if(source.startsWith(marker))return source;
 source=source.replace(/view\.setAppearance\(\{\s*colors\s*,\s*username:\s*user\.username\s*,/, 'view.setAppearance({colors,username:user.username,playerId:user.playerId,');
 return marker+source.replace('/avatar-mode75.js?v=81','/avatar-mode75.js?v=93');
}

export function patchGameClient85(source){
 if(source.startsWith(marker))return {source,r15Ready:true};
 const start=source.indexOf('function ge(O){'),end=source.indexOf('}let ue=await p,ce=ge(',start)+1;
 if(start<0||end<=start)throw Error('R15 actor factory changed');
 let actor=source.slice(start,end);
 actor=once(actor,'function ge(O){','function ge(O){const __rig=__epikR15&&String(O.name).toLowerCase()==="bustus"?__epikR15:R,__isR15=__rig!==R;');
 if(actor.split('R.scene').length!==3)throw Error('R15 actor template changed');
 actor=actor.replaceAll('Eo(R.scene)','Eo(__rig.scene)');
 actor=once(actor,'[...R.animations,...K]','(__isR15?__rig.animations:[...R.animations,...K])');
 actor=once(actor,'if(Fe.name==="Sit"||','if((!__isR15&&Fe.name==="Sit")||');
 actor=actor.replaceAll('nn.name.includes("RightShoulder")','(__isR15?/Right(?:Shoulder|Elbow|Wrist)/.test(nn.name):nn.name.includes("RightShoulder"))');
 actor=once(actor,'["Idle","Walk","Climb","ToolHold"]','["Idle","Walk","Climb","ToolHold","Swim","SwimIdle","Sit"]');
 actor=once(actor,'let Si={root:ee,','let Si={rigType:__isR15?"R15":"R6",root:ee,');
 actor=once(actor,'Oo.source&&zf(Wi,Oo.source','!__isR15&&Oo.source&&zf(Wi,Oo.source');
 actor=once(actor,'Oo.ok&&(zf(Ge,Oo.source','!__isR15&&Oo.ok&&(zf(Ge,Oo.source');
 source=source.slice(0,start)+'const __epikR15=await __epikLoadR15Game(()=>new Fn().loadAsync("/assets/avatar/r15/Avatar-R15.glb?v=93"));'+actor+source.slice(end);
 const swimming=/([\w$]+)\.setState\(([\w$]+)\.swimming\?\(\2\.speed>0\?"Walk":"Idle"\):\2\.state\)/g;
 if([...source.matchAll(swimming)].length!==2)throw Error('R15 swimming state changed');
 source=source.replace(swimming,(_,a,s)=>`${a}.setState(${s}.swimming?(${a}.rigType==="R15"?(${s}.speed>0?"Swim":"SwimIdle"):(${s}.speed>0?"Walk":"Idle")):${s}.state)`);
 return {source:marker+'import {loadR15Template as __epikLoadR15Game} from "/r15-client85.js?v=85";\n'+source.replaceAll('/src/Avatar-2008.glb','/src/Avatar-2008.glb?v=93'),r15Ready:true};
}
