import fs from 'node:fs/promises';
import {decodePNG,encodePNG} from '../src/clothing-png.js';
import {createStudLetterTexture} from '../reference/bodies89/stud-letter.js';
await fs.mkdir('reference/bodies89',{recursive:true});
try{await fs.access('reference/bodies89/surfaces-before89.png');}catch{await fs.copyFile('epikblox-blank/public/thumbnail-textures/surfaces.png','reference/bodies89/surfaces-before89.png');}
const source=await decodePNG(await fs.readFile('reference/bodies89/surfaces-before89.png'),{maxDimension:4096,maxPixels:4194304}),field=createStudLetterTexture().image.data,side=100,width=side*2,height=side*20,pixels=new Uint8ClampedArray(width*height*4);
// The preserved B outline supplies the lettering; only the stud profile changes
// to the classic square bevel. Inlets and other surface patterns are retained.
const ink=(x,y)=>{const fx=Math.max(0,Math.min(63,x*64)),fy=Math.max(0,Math.min(63,y*64)),ix=Math.floor(fx),iy=Math.floor(fy),a=fx-ix,b=fy-iy;return (field[iy*64+ix]*(1-a)+field[iy*64+Math.min(63,ix+1)]*a)*(1-b)+(field[Math.min(63,iy+1)*64+ix]*(1-a)+field[Math.min(63,iy+1)*64+Math.min(63,ix+1)]*a)*b;};
const ramp=(x,a,b)=>Math.max(0,Math.min(1,(x-a)/(b-a)));
const heightAt=(x,y)=>{const q=Math.max(Math.abs(x-.5),Math.abs(y-.5)),plate=1-ramp(q,.29,.35),letter=1-ramp(ink(x,y),123,133);return .055*plate+.008*letter*plate;};
const tile=new Uint8ClampedArray(side*side*4);
for(let y=0;y<side;y++)for(let x=0;x<side;x++){const u=(x+.5)/side,v=(y+.5)/side,h=heightAt(u,v),dx=(heightAt(u+1/side,v)-heightAt(u-1/side,v))*side/2,dy=(heightAt(u,v+1/side)-heightAt(u,v-1/side))*side/2,n=Math.hypot(dx,dy,1),shade=(1+.75*dx+.9*dy)/n;const c=Math.max(50,Math.min(205,128*shade+10*ramp(h,0,.05)));tile.set([c,c,c,255],(y*side+x)*4);}
for(let y=0;y<height;y++)for(let x=0;x<width;x++){const row=Math.floor(y/side),column=Math.floor(x/side),stud=row<4||row>=16&&((row+column)%2===0);const i=stud?((y%side)*side+x%side)*4:(Math.min(source.height-1,Math.floor((y+.5)/height*source.height))*source.width+Math.min(source.width-1,Math.floor((x+.5)/width*source.width)))*4;pixels.set((stud?tile:source.pixels).subarray(i,i+4),(y*width+x)*4);}
const png=await encodePNG({width,height,pixels});await fs.mkdir('dist/img',{recursive:true});await fs.writeFile('dist/img/Surfaces-B89.png',png);await fs.writeFile('dist/thumbnail-textures/surfaces.png',png);await fs.writeFile('epikblox-blank/public/thumbnail-textures/surfaces.png',png);await fs.writeFile('/workspace/scratch/7f0fc0ed844b/square-b89.png',await encodePNG({width:side,height:side,pixels:tile}));console.log({width,height,bytes:png.length});
