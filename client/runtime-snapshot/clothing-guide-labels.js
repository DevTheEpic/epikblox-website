// Only repair the known template's letter shapes, after confirming their contrast.
// The garment outside those letters is never redrawn or erased.
import {hasTemplateBackgroundNative} from './native-core.js';
const faces=[[231,74,128,128],[427,74,128,128],[165,74,64,128],[361,74,64,128],[231,8,128,64],[231,204,128,64],
 [217,355,64,128],[85,355,64,128],[151,355,64,128],[19,355,64,128],[217,289,64,64],[217,485,64,64],
 [308,355,64,128],[440,355,64,128],[506,355,64,128],[374,355,64,128],[308,289,64,64],[308,485,64,64]];
const layouts=new WeakMap(),luma=(p,i)=>(p[i]+p[i+1]+p[i+2])/3;
function layout(reference){
 if(layouts.has(reference))return layouts.get(reference);
 const groups=faces.map(([x,y,w,h])=>{
  const background=((y+3)*585+x+3)*4,level=luma(reference,background),ink=[];
  for(let yy=y+2;yy<y+h-2;yy++)for(let xx=x+2;xx<x+w-2;xx++){const i=(yy*585+xx)*4;if(reference[i+3]>220&&Math.abs(luma(reference,i)-level)>45)ink.push(i);}
  const mask=new Set(ink);
  const letters=ink.map(i=>{
   const px=i/4%585,py=Math.floor(i/4/585),neighbors=[];
   for(let radius=2;radius<=7&&neighbors.length<12;radius++)for(let dy=-radius;dy<=radius;dy++)for(let dx=-radius;dx<=radius;dx++){
    if(Math.max(Math.abs(dx),Math.abs(dy))!==radius)continue;const nx=px+dx,ny=py+dy,j=(ny*585+nx)*4;
    if(nx>x+1&&nx<x+w-2&&ny>y+1&&ny<y+h-2&&!mask.has(j)&&!mask.has(j-4)&&!mask.has(j+4)&&!mask.has(j-585*4)&&!mask.has(j+585*4))neighbors.push(j);
   }
   return {i,neighbors,sign:Math.sign(luma(reference,i)-level)};
  });
  const xs=ink.map(i=>i/4%585),ys=ink.map(i=>Math.floor(i/4/585));
  return {x,y,w,h,level,background,letters,mask,bounds:ink.length?[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)]:null};
 });
 layouts.set(reference,groups);return groups;
}
export function repairGuideLabels(pixels,reference){
 if(pixels.length!==585*559*4||reference.length!==pixels.length)return 0;
 let repaired=0;
 for(const group of layout(reference)){
  const fills=[];let hits=0,valid=0,holes=0,matchingHoles=0;
  if(group.bounds){const [x1,y1,x2,y2]=group.bounds;for(let y=y1;y<=y2;y++)for(let x=x1;x<=x2;x++){const i=(y*585+x)*4;if(pixels[i+3]<100){holes++;if(group.mask.has(i))matchingHoles++;}}}
  for(const {i,neighbors,sign} of group.letters){
   const visible=neighbors.filter(j=>pixels[j+3]>220);if(visible.length<6)continue;
   const color=[0,1,2].map(c=>visible.reduce((sum,j)=>sum+pixels[j+c],0)/visible.length),level=(color[0]+color[1]+color[2])/3;
   valid++;if(pixels[i+3]<100||sign*(luma(pixels,i)-level)>Math.max(3,level*.07))hits++;
   fills.push({i,color,damaged:pixels[i+3]<100||sign*(luma(pixels,i)-level)>Math.max(8,level*.3)});
  }
  const partialLabel=matchingHoles>=8&&matchingHoles>=holes*.9;
  if(valid<12||valid<group.letters.length*.7||hits/valid<.65&&!partialLabel)continue;
  for(const {i,color,damaged} of fills){if(partialLabel&&!damaged)continue;pixels.set([...color,255],i);repaired++;}
 }
 return repaired;
}
export function hasTemplateBackground(pixels,reference){
 return hasTemplateBackgroundNative(pixels,reference)??hasTemplateBackgroundJS(pixels,reference);
}
export function hasTemplateBackgroundJS(pixels,reference){
 for(const {x,y,w,h,background} of layout(reference)){
  let matches=0;
  for(let yy=y+3;yy<y+h-3;yy+=3)for(let xx=x+3;xx<x+w-3;xx+=3){const i=(yy*585+xx)*4;if(pixels[i+3]>0&&[0,1,2].every(c=>Math.abs(pixels[i+c]-reference[background+c])<=3))matches++;}
  if(matches>60)return true;
 }
 return false;
}
