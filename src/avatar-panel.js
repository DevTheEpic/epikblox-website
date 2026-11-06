import {encodePNG} from './clothing-png.js';

// Flatten each clothing face over its skin color before SVG projection. Keeping
// two separately antialiased layers exposes skin-colored lines at panel edges.
export function avatarPanelPixels(color,layers,size=128,material=null){
 const rgb=[0,2,4].map(i=>parseInt(color.slice(i,i+2),16)),pixels=new Uint8ClampedArray(size*size*4);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const out=(y*size+x)*4;pixels.set([...rgb,255],out);
  if(material){
   const {image,repeatX,repeatY}=material,mx=Math.floor(((x+.5)/size*repeatX%1)*image.width),my=Math.floor(((y+.5)/size*repeatY%1)*image.height),i=(my*image.width+mx)*4;
   const shade=(image.pixels[i]*.2126+image.pixels[i+1]*.7152+image.pixels[i+2]*.0722)/255;
   for(let c=0;c<3;c++)pixels[out+c]*=shade;
  }
  for(const {image,rect} of layers){
   const sx=Math.max(0,Math.min(image.width-1,Math.round(rect[0]+1+(x+.5)/size*(rect[2]-3))));
   const sy=Math.max(0,Math.min(image.height-1,Math.round(rect[1]+1+(y+.5)/size*(rect[3]-3))));
   const i=(sy*image.width+sx)*4,a=image.pixels[i+3]/255;
   for(let c=0;c<3;c++)pixels[out+c]=image.pixels[i+c]*a+pixels[out+c]*(1-a);
  }
 }
 return {width:size,height:size,pixels};
}
export async function avatarPanel(color,layers,size=128,material=null){return encodePNG(avatarPanelPixels(color,layers,size,material));}
