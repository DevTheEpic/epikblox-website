const MARKER='/* Epik health and names 86 */\n';
export function patchGameHealth86(source){
 if(source.startsWith(MARKER))return {source,healthReady:true};
 const start=source.indexOf('function z0(s,{document:'),end=source.indexOf('function V0(',start);
 if(start<0||end<=start)throw Error('Health/nameplate factory signature changed');
 const original=source.slice(start,end);
 if(!original.includes('ClassicNameplate')||!original.includes('o.fillText(')||!original.includes('sizeAttenuation:!1'))throw Error('Health/nameplate renderer changed');
 const replacement='function z0(actor,options={}){return __epikNameplate86(actor,{...options,engine:{CanvasTexture:yi,SpriteMaterial:Ts,Sprite:nr,Vector3:I,SRGBColorSpace:ut,LinearFilter:Lt}})}';
 source=source.slice(0,start)+replacement+source.slice(end);
 const manager='Xt=H0(m,L,ce,{getViewportHeight:()=>T.clientHeight||innerHeight})';
 if(source.split(manager).length!==2)throw Error('Health/nameplate manager changed');
 source=source.replace(manager,'Xt=H0(m,L,ce,{getViewportHeight:()=>T.clientHeight||innerHeight,getViewerPosition:()=>ce.root.position})');
 // Health updates use real snapshot values; death and zero maximum cannot display full health.
 const health='let j=V.maxHealth??100,ae=V.health??100,ne=ae/j,oe=Number.isNaN(ne)?1:Math.max(0,Math.min(1,ne)),xe=Number.isFinite(j)&&j>0?j:100;';
 if(source.split(health).length!==2)throw Error('Local health snapshot signature changed');
 source=source.replace(health,'let {maximum:j,value:ae,fraction:oe}=__epikHealth86(V),xe=j;');
 return {source:MARKER+'import {createNameplate2017 as __epikNameplate86,healthState as __epikHealth86} from "/nameplate-2017.js?v=86";\n'+source,healthReady:true};
}
