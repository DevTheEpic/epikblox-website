import {applySurfaceMaterial} from '../epikblox-blank/public/surface-shader.js';

const marker='/* Epik current-client surface normals 90 */\n';
export function patchWorldSurfaces90(source){
 if(source.includes(marker))return source;
 const material=/function ([\w$]+)\(([\w$]+),([\w$]+),([\w$]+)="studs"\)\{return \2\.map=\3,[\s\S]*?"epik-supplied-surfaces-7",\2\.needsUpdate=!0,\2\}/g;
 const matches=[...source.matchAll(material)];
 if(matches.length!==1)throw Error('World surface material signature changed');
 source=source.replace(matches[0][0],applySurfaceMaterial.toString().replace(/^function[^(]+/, 'function '+matches[0][1]));
 const crop=/function ([\w$]+)\([\s\S]{0,300}?throw new Error\("Invalid surface strip\."\);[\s\S]{0,700}?\.anisotropy=[\w$]+,([\w$]+)\}/g;
 const crops=[...source.matchAll(crop)];
 if(crops.length!==1)throw Error('World surface atlas signature changed');
 const ctor=/new ([\w$]+)\([\w$]+\)/g;
 const textureCtor=[...crops[0][0].matchAll(ctor)].at(-1)?.[1];
 if(!textureCtor)throw Error('Surface texture constructor missing');
 source=source.replace(crops[0][0],`function ${crops[0][1]}(image,section,{cell=false,anisotropy=4}={}){
 if(!(image.width>0&&image.height>0)||!Number.isInteger(section)||section<0||section>4)throw Error('Invalid surface strip.');
 const half=image.height/2,side=Math.round(image.width/2);
 const make=offset=>{const canvas=document.createElement('canvas');canvas.width=cell?side:side*2;canvas.height=cell?side:side*4;canvas.getContext('2d').drawImage(image,0,offset+section*half/5,cell?image.width/2:image.width,cell?half/20:half/5,0,0,canvas.width,canvas.height);const t=new ${textureCtor}(canvas);t.colorSpace='';t.wrapS=t.wrapT=1000;t.magFilter=1006;t.minFilter=1008;t.anisotropy=anisotropy;return t;};
 const color=make(0);color.userData.surfaceNormal=make(half);return color;}`);
 return marker+source.replaceAll('/img/Surfaces-B89.png?v=89','/img/Surfaces-E101.png?v=101');
}
