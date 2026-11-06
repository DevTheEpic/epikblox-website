const marker='/* Epik tiered graphics and motion 91 */\n';
const imports='import {graphicsProfile as __epikGraphics91,shadowProfile as __epikShadow91,movementState as __epikState91} from "/graphics91.js?v=91";\nimport {createLighting91 as __epikLighting91} from "/lighting91.js?v=91";\n';
export function patchGraphics91(source){
 if(source.includes(marker))return source;
 const once=(needle,value)=>{if(source.split(needle).length!==2)throw Error('Graphics91 signature changed: '+needle.slice(0,60));source=source.replace(needle,value);};
 once('let ee=T0(O,_.capabilities.maxTextureSize),fe=Ue.shadow.camera','let ee=__epikShadow91(N.profile,_.capabilities.maxTextureSize),fe=Ue.shadow.camera');
 once('je(Bd[0]);','N.onProfileChange=()=>je();je(Bd[0]);');
 once('c.onBeforeRender=function(x,b,v){if(g||m)return;', 'c.onBeforeRender=function(x,b,v){if(g||m)return;const quality=__epikGraphics91(x);if(!quality.reflections){u.reflected.value=0;return}i=quality.reflectionFPS;');
 once('Math.min(.75,768/Math.max(d.x,d.y))','Math.min(1,quality.reflectionSize/Math.max(d.x,d.y))');
 // Real water glints are disabled along with reflection rendering on the lower tiers.
 once('u.reflected.value=0;return}i=quality.reflectionFPS;','u.reflected.value=0;return}i=quality.reflectionFPS;');
 once('result+=vec3(.9,.95,1.0)*glint*.4*daylight;','result+=vec3(.9,.95,1.0)*glint*.4*daylight*reflected;');
 once('ce.setState(dt.swimming?(ce.rigType==="R15"?(dt.speed>0?"Swim":"SwimIdle"):(dt.speed>0?"Walk":"Idle")):dt.state)','ce.setState(__epikState91(dt))');
 const remote=/([\w$]+)\.setState\(([\w$]+)\.swimming\?\(\1\.rigType==="R15"\?\(\2\.speed>0\?"Swim":"SwimIdle"\):\(\2\.speed>0\?"Walk":"Idle"\)\):\2\.state\)/g;
 if([...source.matchAll(remote)].length!==1)throw Error('Remote movement state signature changed');source=source.replace(remote,'$1.setState(__epikState91($2))');
 once('["Idle","Walk","Climb","ToolHold","Swim","SwimIdle","Sit"]','["Idle","Walk","Run","SlowWalk","Climb","ToolHold","Swim","SwimIdle","Sit"]');
 once('let[R,J,le]=await Promise.all','const __light91=__epikLighting91(_,m,L,We);let[R,J,le]=await Promise.all');
 once('me?.update(We),b(m)','me?.update(We),__light91.update(N.profile,we,me),b(m)');
 once('_.render(m,L),Et.render(_)','_.render(m,L),__light91.render(N.profile),Et.render(_)');
 once('dispose(){mx(),rl(),','dispose(){__light91.dispose(),mx(),rl(),');
 return marker+imports+source;
}
