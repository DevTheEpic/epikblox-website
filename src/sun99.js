export function patchSun99(source){
 if(source.includes('"epik-soft-sun98"'))return source;
 const once=(a,b)=>{if(source.split(a).length!==2)throw Error("Sun99 source signature changed: "+a.slice(0,75));source=source.replace(a,b);};
 once('o=["sun.jpg","sun-rays.jpg","moon.jpg","moon-alpha.jpg"],a=await Promise.all(o.map(w=>r.loadAsync("/textures/2008/"+w)))','o=["/textures/epik/sun98-mask.svg","/textures/epik/sun98-flare.svg","/textures/2008/moon.jpg","/textures/2008/moon-alpha.jpg"],a=await Promise.all(o.map(w=>r.loadAsync(w)))');
 once('g=y(null,20,!1,l)','g=y(null,3.6,!1,l)');
 once('g.material.color.set("#ffe3a1"),g.scale.multiplyScalar(1.25),g.material.opacity=.88','g.material.color.set("#fff2d6"),g.material.opacity=.86');
 once('diffuseColor.a=smoothstep(.24,.60,diffuseColor.a);','diffuseColor.a=pow(diffuseColor.a,1.1);');
 once('"soft-classic-sun-2"','"epik-soft-sun98"');
 return source;
}
