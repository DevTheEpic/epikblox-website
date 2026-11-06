const marker='/* Epik overlapping motion 92 */\n';
export function patchMotion92(source){
 if(source.includes(marker))return source;
 const needle='this.transitions.transition("body",nn,Ht)';
 if(source.split(needle).length!==2)throw Error('Motion92 transition signature changed');
 return marker+'import {transitionMotion92 as __motion92} from "/motion92.js?v=92";\n'+source.replace(needle,'__motion92(this,nn,Ht,vr.body)');
}
