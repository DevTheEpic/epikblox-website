export function patchClient112(source){
 const replace=(from,to)=>{if(source.split(from).length!==2)throw Error('Client112 boundary changed: '+from.slice(0,70));source=source.replace(from,to);};
 replace('ee&&ee.normal.y>.55&&($n=fe,Tr=0,Xt.destination(fe));return','return');
 source=source.replaceAll(',["Click to Move","Click to Move"]','').replaceAll(',"Click to Move"','').replace('i.hidden=e==="Click to Move"','i.hidden=false').replace('i.hidden=w==="Click to Move"','i.hidden=false');
 if(source.includes('Click to Move'))throw Error('Click-to-move option remains');
 replace('import {addRevivalTerrain106 as __terrain105} from "/terrain106.js?v=106";','import {addEpikTerrain111 as __terrain105} from "/terrain111.js";');
 replace('"/api/multiplayer-ticket?game="+encodeURIComponent(r)','"/api/multiplayer-ticket?game="+encodeURIComponent(r)+(new URL(location.href).searchParams.has("serverId")?"&serverId="+encodeURIComponent(new URL(location.href).searchParams.get("serverId")):"")');
 return source;
}

export function patchBuild112(source){
 const marker='ie&&ie.normal.y>.55&&(fi=ve,Vr=0,on.destination(ve));return';
 if(source.split(marker).length!==2)throw Error('Build click handler changed');
 source=source.replace(marker,'return').replaceAll(',["Click to Move","Click to Move"]','').replaceAll(',"Click to Move"','').replaceAll(/i\.hidden=[A-Za-z]+==="Click to Move"/g,'i.hidden=false');
 if(source.includes('Click to Move'))throw Error('Build click option remains');
 return source;
}
