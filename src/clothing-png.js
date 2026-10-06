import {cleanTemplateClothing,CLOTHING_TEMPLATES} from '../epikblox-blank/public/clothing-template.js';
const signature=[137,80,78,71,13,10,26,10];
const join=arrays=>{const out=new Uint8Array(arrays.reduce((s,a)=>s+a.length,0));let offset=0;for(const a of arrays){out.set(a,offset);offset+=a.length;}return out;};
async function streamBytes(bytes,stream,limit){const reader=new Blob([bytes]).stream().pipeThrough(stream).getReader(),chunks=[];let length=0;for(;;){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>limit){await reader.cancel();throw Error('Image is too large.');}chunks.push(value);}return join(chunks);}
export async function decodePNG(bytes){
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);if(bytes.length<33||!signature.every((n,i)=>bytes[i]===n))throw Error('Not a PNG');
 const w=v.getUint32(16),h=v.getUint32(20),depth=bytes[24],type=bytes[25],channels={0:1,2:3,3:1,4:2,6:4}[type];
 if(!w||!h||w>1024||h>1024||!channels||bytes[28]||!(depth===8||type===3&&[1,2,4].includes(depth)))throw Error('Unsupported PNG layout');
 const chunks=[];let palette,alpha;
 for(let p=8;p+12<=bytes.length;){const n=v.getUint32(p);if(n>bytes.length-p-12)throw Error('Invalid PNG');const name=String.fromCharCode(...bytes.subarray(p+4,p+8)),data=bytes.subarray(p+8,p+8+n);if(name==='IDAT')chunks.push(data);if(name==='PLTE')palette=data;if(name==='tRNS')alpha=data;p+=n+12;}
 const stride=Math.ceil(w*channels*depth/8),bpp=Math.max(1,Math.ceil(channels*depth/8));
 const raw=await streamBytes(join(chunks),new DecompressionStream('deflate'),(stride+1)*h);if(raw.length!==(stride+1)*h)throw Error('Invalid PNG rows');
 const scan=new Uint8Array(stride*h),pixels=new Uint8ClampedArray(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<stride;x++){
  const filter=raw[y*(stride+1)],a=x>=bpp?scan[y*stride+x-bpp]:0,b=y?scan[(y-1)*stride+x]:0,c=y&&x>=bpp?scan[(y-1)*stride+x-bpp]:0;
  let prediction=0;if(filter===1)prediction=a;else if(filter===2)prediction=b;else if(filter===3)prediction=Math.floor((a+b)/2);else if(filter===4){const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);prediction=pa<=pb&&pa<=pc?a:pb<=pc?b:c;}else if(filter!==0)throw Error('Invalid PNG filter');
  scan[y*stride+x]=(raw[y*(stride+1)+x+1]+prediction)&255;
 }
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const dest=(y*w+x)*4,src=y*stride+x*channels;let r,g,b,a=255;
  if(type===3){const idx=(scan[y*stride+Math.floor(x*depth/8)]>>(8-depth-(x*depth%8)))&((1<<depth)-1);if(!palette||idx*3+2>=palette.length)throw Error('Invalid palette');[r,g,b]=palette.subarray(idx*3,idx*3+3);a=alpha?.[idx]??255;}
  else if(type===0||type===4){r=g=b=scan[src];if(type===4)a=scan[src+1];else if(alpha&&r===alpha[1])a=0;}
  else{[r,g,b]=scan.subarray(src,src+3);if(type===6)a=scan[src+3];else if(alpha&&r===alpha[1]&&g===alpha[3]&&b===alpha[5])a=0;}
  pixels.set([r,g,b,a],dest);
 }
 return {width:w,height:h,pixels};
}
const table=Array.from({length:256},(_,i)=>{for(let j=0;j<8;j++)i=i&1?0xedb88320^(i>>>1):i>>>1;return i>>>0;});
function chunk(type,data){const out=new Uint8Array(data.length+12),v=new DataView(out.buffer);v.setUint32(0,data.length);out.set(new TextEncoder().encode(type),4);out.set(data,8);let crc=0xffffffff;for(const n of out.subarray(4,-4))crc=table[(crc^n)&255]^(crc>>>8);v.setUint32(out.length-4,(crc^0xffffffff)>>>0);return out;}
export async function encodePNG({width,height,pixels}){
 const header=new Uint8Array(13),v=new DataView(header.buffer);v.setUint32(0,width);v.setUint32(4,height);header[8]=8;header[9]=6;
 const rows=new Uint8Array((width*4+1)*height);for(let y=0;y<height;y++)rows.set(pixels.subarray(y*width*4,(y+1)*width*4),y*(width*4+1)+1);
 const compressed=await streamBytes(rows,new CompressionStream('deflate'),rows.length+10000);
 return join([new Uint8Array(signature),chunk('IHDR',header),chunk('IDAT',compressed),chunk('IEND',new Uint8Array())]);
}
const references=new WeakMap();
export async function cleanClothingPNG(bytes,env){
 if(bytes.length<29||new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(16)!==585||new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(20)!==559)return bytes;
 try{
  if(!references.has(env.ASSETS))references.set(env.ASSETS,Promise.all(CLOTHING_TEMPLATES.map(path=>env.ASSETS.fetch(new Request('https://assets.local'+path)).then(async r=>{if(!r.ok)throw Error('Missing template');return decodePNG(new Uint8Array(await r.arrayBuffer()));}))).catch(error=>{references.delete(env.ASSETS);throw error;}));
  const [image,templates]=await Promise.all([decodePNG(bytes),references.get(env.ASSETS)]);
  let changed=0;for(const reference of templates)changed+=cleanTemplateClothing(image.pixels,reference.pixels);
  return changed?encodePNG(image):bytes;
 }catch{return bytes;}
}
