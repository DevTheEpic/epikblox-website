import {decodePNG} from './clothing-png.js';
export const THUMBNAIL_TEXTURE_FILES=['surfaces','day','night','grass','side','sand','rock','water'];
const wrap=v=>((v%1)+1)%1;
function level(image,u,v){
 const x=Math.max(0,Math.min(image.width-1,u*(image.width-1))),y=Math.max(0,Math.min(image.height-1,v*(image.height-1))),x0=Math.floor(x),y0=Math.floor(y),x1=Math.min(x0+1,image.width-1),y1=Math.min(y0+1,image.height-1),fx=x-x0,fy=y-y0;
 const a=(y0*image.width+x0)*4,b=(y0*image.width+x1)*4,c=(y1*image.width+x0)*4,d=(y1*image.width+x1)*4,p=image.pixels;
 return [0,1,2].map(k=>(p[a+k]*(1-fx)+p[b+k]*fx)*(1-fy)+(p[c+k]*(1-fx)+p[d+k]*fx)*fy);
}
function mipmap(image){
 const levels=[image];while(image.width>1||image.height>1){const width=Math.max(1,Math.floor(image.width/2)),height=Math.max(1,Math.floor(image.height/2)),pixels=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){const rgb=level(image,(x+.5)/width,(y+.5)/height);pixels.set([...rgb,255],(y*width+x)*4);}image={width,height,pixels};levels.push(image);
 }return levels;
}
function band(image,section){
 const side=Math.round(image.width/2),width=side*2,height=side*4,pixels=new Uint8ClampedArray(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++)pixels.set([...level(image,(x+.5)/width,(section+(y+.5)/height)/5),255],(y*width+x)*4);
 return mipmap({width,height,pixels});
}
export async function loadThumbnailTextures(read){
 const images={};
 // Sequential decoding keeps the Workers isolate's peak memory bounded.
 for(const name of THUMBNAIL_TEXTURE_FILES)images[name]=await decodePNG(new Uint8Array(await read('/thumbnail-textures/'+name+'.png')),{maxDimension:2048,maxPixels:2097152});
 const waterPixels=new Uint8ClampedArray(128*128*4);for(let y=0;y<128;y++)for(let x=0;x<128;x++)waterPixels.set(images.water.pixels.subarray(((y+1)*650+x+1)*4,((y+1)*650+x+1)*4+4),(y*128+x)*4);
 return {water:mipmap({width:128,height:128,pixels:waterPixels}),day:images.day,night:images.night,studs:band(images.surfaces,0),inlets:band(images.surfaces,1),...Object.fromEntries(['grass','side','sand','rock'].map(k=>[k,mipmap(images[k])]))};
}
export function sampleMapTexture(levels,u,v,lod=0){return level(levels[Math.max(0,Math.min(levels.length-1,Math.round(lod)))],wrap(u),1-wrap(v));}
const CROSS_FACES=[[3,1],[1,1],[2,0],[2,2],[2,1],[0,1]];
export function sampleMapSky(image,direction,classic=false){
 const [x,y,z]=[-direction[0],direction[1],direction[2]],ax=Math.abs(x),ay=Math.abs(y),az=Math.abs(z);let face,u,v,major;
 if(ax>=ay&&ax>=az){face=x>=0?0:1;u=x>=0?-z:z;v=-y;major=ax;}else if(ay>=az){face=y>=0?2:3;u=x;v=y>=0?z:-z;major=ay;}else{face=z>=0?4:5;u=z>=0?x:-x;v=-y;major=az;}
 u=(u/major+1)/2;v=(v/major+1)/2;
 const size=Math.round(image.width/4),middle=classic?Math.floor((image.height-size)/2):size,rows=[[0,middle],[middle,size],[middle+size,image.height-middle-size]],[column,row]=CROSS_FACES[face],[top,height]=rows[row],left=Math.round(column*image.width/4),right=Math.round((column+1)*image.width/4),inset=classic?1:0;
 return level(image,(left+inset+u*(right-left-2*inset-1))/(image.width-1),(top+inset+v*(height-2*inset-1))/(image.height-1));
}
