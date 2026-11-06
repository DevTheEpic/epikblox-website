const once=(s,from,to)=>{if(s.split(from).length!==2)throw Error('Fullscreen120 boundary changed');return s.replace(from,to);};
export function patchWindow120(source,build=false){
 const action=build?'T':'S',note=build?'ee':'$',nav=build?'F':'k';
 const from=`let se=${action}(d.fullscreenElement?"Exit Fullscreen":"Fullscreen",async()=>{try{d.fullscreenElement?await d.exitFullscreen():await d.documentElement.requestFullscreen(),se.textContent=d.fullscreenElement?"Exit Fullscreen":"Fullscreen"}catch{${note}.textContent="Fullscreen is unavailable in this browser."}});se.disabled=!d.documentElement.requestFullscreen;let ${note}=p("p");${note}.setAttribute("role","status"),d.documentElement.dataset.epikApp||x.append(se),x.append(${note},${action}("Back",()=>${nav}("main")))`;
 const to=`let se=${action}("Fullscreen (F11)",()=>{}),${note}=p("p");${note}.setAttribute("role","status"),x.append(se),__fullscreen120(d,se,${note}),x.append(${note},${action}("Back",()=>${nav}("main")))`;
 return 'import {installFullscreenSetting120 as __fullscreen120} from "/fullscreen120.js";\n'+once(source,from,to);
}
export function patchClassicMenu120(source){
 // The bundled Play/Build menus are patched separately; preserve the public module too.
 const match=/   const fullscreen=action\(doc\.fullscreenElement\?[\s\S]*?if\(!doc\.documentElement\.dataset\.epikApp\)dialog\.append\(fullscreen\);/.exec(source);
 if(!match)throw Error('Fullscreen120 classic menu boundary changed');
 return 'import {installFullscreenSetting120} from "/fullscreen120.js";\n'+source.replace(match[0],"   const fullscreen=action('Fullscreen (F11)',()=>{}),note=make('p');note.setAttribute('role','status');dialog.append(fullscreen);installFullscreenSetting120(doc,fullscreen,note);");
}
