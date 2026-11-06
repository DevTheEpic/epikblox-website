// Only unchanged pixels at the same template coordinates are removed.
// A broad color key would incorrectly erase blue or black clothing artwork.
import {repairGuideLabels,hasTemplateBackground} from './clothing-guide-labels.js';
import {loadCppCore,clearTemplatePixelsNative} from './native-core.js';
export const CLOTHING_TEMPLATES=['/assets/clothing/shirt-template.png','/assets/clothing/classic-shirt-template.png'];
export function cleanTemplateClothing(pixels,reference){
 if(hasTemplateBackground(pixels,reference))return clearTemplatePixels(pixels,reference);
 return repairGuideLabels(pixels,reference);
}
export function clearTemplatePixels(pixels,reference){
 return clearTemplatePixelsNative(pixels,reference)??clearTemplatePixelsJS(pixels,reference);
}
export function clearTemplatePixelsJS(pixels,reference){
 if(pixels.length!==reference.length)return 0;
 let matches=0,removed=0;
 const same=i=>reference[i+3]>0&&pixels[i+3]>0&&Math.abs(pixels[i]-reference[i])<=3&&Math.abs(pixels[i+1]-reference[i+1])<=3&&Math.abs(pixels[i+2]-reference[i+2])<=3;
 for(let i=0;i<pixels.length;i+=4)if(same(i))matches++;
 if(matches<32)return 0;
 for(let i=0;i<pixels.length;i+=4)if(same(i)){pixels[i+3]=0;removed++;}
 return removed;
}
let template;
export async function cleanClothingImage(image){
 if(image.width!==585||image.height!==559)return image;
 template ||= Promise.all(CLOTHING_TEMPLATES.map(src=>new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>{const c=document.createElement('canvas');c.width=585;c.height=559;const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(img,0,0);resolve(ctx.getImageData(0,0,585,559).data);};img.onerror=()=>{template=null;reject(Error('Shirt template could not load.'));};img.src=src;})));
 // Start compilation beside template loading; optional acceleration has a bounded
 // fallback and never delays unrelated page controls or module initialization.
 const [references]=await Promise.all([template,loadCppCore()]),canvas=document.createElement('canvas');canvas.width=585;canvas.height=559;
 const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(image,0,0);const pixels=ctx.getImageData(0,0,585,559);
 let changed=0;for(const reference of references)changed+=cleanTemplateClothing(pixels.data,reference);
 if(!changed)return image;
 ctx.putImageData(pixels,0,0);return canvas;
}
