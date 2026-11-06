const marker='/* Epik hand grips 88 */\n';
export function patchToolGrips88(source){
 if(source.includes(marker))return source;
 const replacements=[
 ['let n=s.model.getObjectByName("RightShoulder"),i=s.actions.ToolHold','let n=__toolAnchor88(s),i=s.actions.ToolHold'],
 ['let t=s.model.getObjectByName("RightShoulder"),n=s.actions.ToolHold','let t=__toolAnchor88(s),n=s.actions.ToolHold'],
 ['let V=G.model.getObjectByName("RightShoulder");','let V=__toolAnchor88(G);'],
 ['r.quaternion.fromArray(i.values).invert()','r.quaternion.fromArray(__legacyHold88(s,i.values)).invert()'],
 ['new rt().fromArray(n.values).invert()','new rt().fromArray(__legacyHold88(s,n.values)).invert()']
 ];
 for(const [a,b]of replacements){if(source.split(a).length!==2)throw Error('Tool grip signature changed: '+a);source=source.replace(a,b);}
 return marker+'import {toolAnchor88 as __toolAnchor88,legacyHold88 as __legacyHold88} from "/tool-grip88.js";\n'+source;
}
