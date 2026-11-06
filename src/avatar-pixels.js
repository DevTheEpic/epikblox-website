import jpeg from 'jpeg-js';
import decodeWebP,{init as initWebP} from '@jsquash/webp/decode.js';
import {decodePNG,encodePNG} from './clothing-png.js';

let webpModule,webpReady;
export function configureAvatarWebP(module){webpModule=module;webpReady=undefined;}
export async function decodeAvatarPixels(bytes){
 let image;
 if(bytes[0]===137)image=await decodePNG(bytes,{maxDimension:2048,maxPixels:4*1024*1024});
 else if(bytes[0]===255&&bytes[1]===216){const result=jpeg.decode(bytes,{useTArray:true,maxResolutionInMP:4,maxMemoryUsageInMB:24});image={width:result.width,height:result.height,pixels:result.data};}
 else if(String.fromCharCode(...bytes.subarray(0,4))==='RIFF'){
  let width=0,height=0;
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),kind=String.fromCharCode(...bytes.subarray(12,16));
  if(kind==='VP8X'&&bytes.length>=30){width=1+bytes[24]+bytes[25]*256+bytes[26]*65536;height=1+bytes[27]+bytes[28]*256+bytes[29]*65536;}
  else if(kind==='VP8 '&&bytes.length>=30){width=view.getUint16(26,true)&16383;height=view.getUint16(28,true)&16383;}
  else if(kind==='VP8L'&&bytes.length>=25){const bits=view.getUint32(21,true);width=1+(bits&16383);height=1+((bits>>>14)&16383);}
  if(!width||!height||width*height>4*1024*1024)throw Error('Unsupported WebP dimensions');
  if(!webpModule)throw Error('WebP decoder not configured');
  await (webpReady||=initWebP(webpModule));
  const result=await decodeWebP(bytes);image={width:result.width,height:result.height,pixels:result.data};
 }else throw Error('Unsupported avatar texture');
 if(!image.width||!image.height||image.width*image.height>4*1024*1024)throw Error('Avatar texture too large');
 return image;
}

// Composite a face decal before projection, so transparent pixels show skin.
export function overlayFace(panel,face){
 const {width,height,pixels}=panel;
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const u=((x+.5)/width-.275)/.45,v=((y+.5)/height-.05)/.9;
  if(u<0||u>=1||v<0||v>=1)continue;
  const i=(Math.floor(v*face.height)*face.width+Math.floor(u*face.width))*4,o=(y*width+x)*4,a=face.pixels[i+3]/255;
  for(let c=0;c<3;c++)pixels[o+c]=face.pixels[i+c]*a+pixels[o+c]*(1-a);
 }
 return panel;
}

const wrap=(u,mode)=>mode===1000?u-Math.floor(u):mode===1002?1-Math.abs((u%2+2)%2-1):Math.max(0,Math.min(1,u));

// A shared depth buffer resolves intersecting meshes per pixel. No SVG triangle
// clipping or antialiasing occurs inside the image; only the final silhouette is
// antialiased by downsampling the complete, opaque surface coverage.
export async function rasterAvatar(triangles,width,height){
 const scale=2,w=width*scale,h=height*scale,rgba=new Float32Array(w*h*4),depth=new Float32Array(w*h);depth.fill(Infinity);
 const sorted=[...triangles].sort((a,b)=>b.z-a.z);
 for(let pass=0;pass<2;pass++)for(const triangle of sorted){
  const {p,uv,image,opacity=1,alphaTest=0,wrapS=1001,wrapT=1001,tint=[1,1,1]}=triangle;
  const [a,b,c]=p.map(v=>({x:v.x*scale,y:v.y*scale,z:v.z}));
  const area=(b.y-c.y)*(a.x-c.x)+(c.x-b.x)*(a.y-c.y);if(Math.abs(area)<1e-8)continue;
  const minX=Math.max(0,Math.floor(Math.min(a.x,b.x,c.x))),maxX=Math.min(w-1,Math.ceil(Math.max(a.x,b.x,c.x)));
  const minY=Math.max(0,Math.floor(Math.min(a.y,b.y,c.y))),maxY=Math.min(h-1,Math.ceil(Math.max(a.y,b.y,c.y)));
  const color=triangle.color.match(/[0-9a-f]{2}/gi).map(v=>parseInt(v,16));
  for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++){
   const px=x+.5,py=y+.5,wa=((b.y-c.y)*(px-c.x)+(c.x-b.x)*(py-c.y))/area,wb=((c.y-a.y)*(px-c.x)+(a.x-c.x)*(py-c.y))/area,wc=1-wa-wb;
   if(wa< -1e-7||wb< -1e-7||wc< -1e-7)continue;
   const z=wa*a.z+wb*b.z+wc*c.z,offset=y*w+x;if(z>depth[offset]+1e-7)continue;
   let r=color[0],g=color[1],blue=color[2],alpha=opacity;
   if(image){
    const u=wrap(wa*uv[0][0]+wb*uv[1][0]+wc*uv[2][0],wrapS),v=wrap(wa*uv[0][1]+wb*uv[1][1]+wc*uv[2][1],wrapT);
    const tx=Math.min(image.width-1,Math.floor(u*image.width)),ty=Math.min(image.height-1,Math.floor(v*image.height)),i=(ty*image.width+tx)*4;
    r=image.pixels[i]*tint[0];g=image.pixels[i+1]*tint[1];blue=image.pixels[i+2]*tint[2];alpha*=image.pixels[i+3]/255;
   }
   if(alpha<=0||alpha<alphaTest||(pass===0)!==(alpha>=.999))continue;
   const out=offset*4;
   if(pass===0){depth[offset]=z;rgba[out]=r;rgba[out+1]=g;rgba[out+2]=blue;rgba[out+3]=1;}
   else{const remain=1-alpha;rgba[out]=r*alpha+rgba[out]*remain;rgba[out+1]=g*alpha+rgba[out+1]*remain;rgba[out+2]=blue*alpha+rgba[out+2]*remain;rgba[out+3]=alpha+rgba[out+3]*remain;}
  }
 }
 const pixels=new Uint8ClampedArray(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const out=(y*width+x)*4;let alpha=0,r=0,g=0,b=0;
  for(let sy=0;sy<scale;sy++)for(let sx=0;sx<scale;sx++){const i=((y*scale+sy)*w+x*scale+sx)*4;r+=rgba[i];g+=rgba[i+1];b+=rgba[i+2];alpha+=rgba[i+3];}
  if(alpha){pixels[out]=r/alpha;pixels[out+1]=g/alpha;pixels[out+2]=b/alpha;pixels[out+3]=alpha/4*255;}
 }
 return encodePNG({width,height,pixels});
}
