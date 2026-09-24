import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const directory=new URL('../epikblox-blank/public/assets/epikcola/',import.meta.url);
const source=readFileSync(new URL('bloxy-cola-10470609.mesh',directory),'utf8');
if(!source.startsWith('version 1.00'))throw new Error('Expected the original Bloxy Cola mesh.');
const values=[...source.matchAll(/\[([^\]]+)\]/g)].map(m=>m[1].split(',').map(Number));
const faces=Number(source.split(/\r?\n/)[1]);
if(values.length!==faces*9||!values.flat().every(Number.isFinite))throw new Error('Invalid source mesh');
const positions=values.filter((_,i)=>i%3===0),normals=values.filter((_,i)=>i%3===1),originalUV=values.filter((_,i)=>i%3===2);
const min=[0,1,2].map(k=>Math.min(...positions.map(p=>p[k]))),max=[0,1,2].map(k=>Math.max(...positions.map(p=>p[k])));
const center=min.map((v,k)=>(v+max[k])/2),scale=1.5/(max[1]-min[1]);
const radius=Math.max(...positions.map(p=>Math.hypot(p[0]-center[0],p[2]-center[2])));
const bodyTriangles=[];
for(let i=0;i<positions.length;i+=3) {
  const y=positions.slice(i,i+3).map(p=>p[1]);
  if(Math.min(...y)>-1&&Math.max(...y)<.823&&Math.max(...y)-Math.min(...y)>1.8)bodyTriangles.push(i);
}
if(bodyTriangles.length!==24)throw new Error('The original twelve-sided label must have 24 triangles.');
const bodyVertices=bodyTriangles.flatMap(i=>[i,i+1,i+2]);
const uMin=Math.min(...bodyVertices.map(i=>originalUV[i][0])),uMax=Math.max(...bodyVertices.map(i=>originalUV[i][0]));
const vMin=Math.min(...bodyVertices.map(i=>originalUV[i][1])),vMax=Math.max(...bodyVertices.map(i=>originalUV[i][1]));
const uv=[];
for(let i=0;i<positions.length;i+=3) {
  const body=bodyTriangles.includes(i),top=positions.slice(i,i+3).reduce((s,p)=>s+p[1],0)>0;
  for(let j=i;j<i+3;j++) {
    const p=positions[j];
    if(body) {
      // One continuous wrap, using only the label area of the unchanged artwork.
      // Stay inside the opaque pixels so the atlas border cannot form a seam.
      uv.push((1.5+(originalUV[j][0]-uMin)/(uMax-uMin)*346)/350,(138.5+(vMax-originalUV[j][1])/(vMax-vMin)*164)/305);
    }else {
      // Project the supplied metal-end photographs onto caps and rolled rims.
      uv.push(((top?62:201)+(p[0]-center[0])/radius*58)/350,(63+(p[2]-center[2])/radius*58)/305);
    }
  }
}
const image=readFileSync(new URL('epikcola-texture.png',directory));
if(image.readUInt32BE(16)!==350||image.readUInt32BE(20)!==305)throw new Error('Texture atlas dimensions changed; review UV regions.');
const p=new Float32Array(positions.flatMap(v=>v.map((x,k)=>(x-center[k])*scale)));
const n=new Float32Array(normals.flatMap(v=>{const length=Math.hypot(...v);return v.map(x=>x/length);}));
const indices=new Uint16Array(positions.map((_,i)=>i));
const chunks=[],views=[];let byteLength=0;
for(const array of [p,n,new Float32Array(uv),indices,image]) {
  const bytes=Buffer.isBuffer(array)?array:Buffer.from(array.buffer);
  views.push({buffer:0,byteOffset:byteLength,byteLength:bytes.length});chunks.push(bytes);byteLength+=bytes.length;
  const pad=(4-byteLength%4)%4;chunks.push(Buffer.alloc(pad));byteLength+=pad;
}
const json={asset:{version:'2.0',generator:'EpikBlox original Bloxy Cola importer'},scene:0,scenes:[{nodes:[0]}],nodes:[{name:'EpikCola',mesh:0}],
  meshes:[{name:'OriginalBloxyCola',primitives:[{attributes:{POSITION:0,NORMAL:1,TEXCOORD_0:2},indices:3,material:0}]}],
  buffers:[{byteLength}],bufferViews:views,
  accessors:[{bufferView:0,componentType:5126,count:positions.length,type:'VEC3',min:min.map((x,k)=>(x-center[k])*scale),max:max.map((x,k)=>(x-center[k])*scale)},
    {bufferView:1,componentType:5126,count:positions.length,type:'VEC3'},
    {bufferView:2,componentType:5126,count:positions.length,type:'VEC2'},
    {bufferView:3,componentType:5123,count:positions.length,type:'SCALAR'}],
  images:[{name:'Original Epik Cola artwork',bufferView:4,mimeType:'image/png'}],textures:[{sampler:0,source:0}],
  samplers:[{magFilter:9729,minFilter:9987,wrapS:33071,wrapT:33071}],
  materials:[{name:'Epik Cola wrap',pbrMetallicRoughness:{baseColorTexture:{index:0},metallicFactor:0,roughnessFactor:.8}}],
  extras:{sourceMeshAssetId:10470609,sourceTriangleCount:faces,labelWrapDegrees:360,texturePixelsUnchanged:true}};
const raw=Buffer.from(JSON.stringify(json)),header=Buffer.concat([raw,Buffer.alloc((4-raw.length%4)%4,32)]),binary=Buffer.concat(chunks);
const out=Buffer.alloc(28+header.length+binary.length);out.writeUInt32LE(0x46546c67,0);out.writeUInt32LE(2,4);out.writeUInt32LE(out.length,8);
out.writeUInt32LE(header.length,12);out.writeUInt32LE(0x4e4f534a,16);header.copy(out,20);
out.writeUInt32LE(binary.length,20+header.length);out.writeUInt32LE(0x004e4942,24+header.length);binary.copy(out,28+header.length);
const path=new URL('epikcola.glb',directory);writeFileSync(path,out);
console.log(JSON.stringify({path:fileURLToPath(path),triangles:faces,height:1.5,width:(max[0]-min[0])*scale,bodyTriangles:bodyTriangles.length,bytes:out.length}));
