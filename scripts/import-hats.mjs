import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import * as T from 'three';
import {FBXLoader} from 'three/addons/loaders/FBXLoader.js';
import {createTeapotGeometry} from '../epikblox-blank/public/teapot-geometry.js';

// Usage: node scripts/import-hats.mjs '/path/to/Cheez Hat.fbx'
// Keeps the uploaded mesh, UV layout and embedded PNG; no re-created artwork.
const sourcePath=process.argv[2];
if(!sourcePath)throw new Error('Supply the original Cheez Hat.fbx.');
const directory=new URL('../epikblox-blank/public/assets/accessories/',import.meta.url);
mkdirSync(directory,{recursive:true});

function writeGLB(name,geometry,material,image,extras={}){
  geometry.computeBoundingBox();
  const chunks=[],bufferViews=[],accessors=[];
  let byteLength=0;
  const addBytes=(bytes,target)=>{
    const view=bufferViews.length;
    bufferViews.push({buffer:0,byteOffset:byteLength,byteLength:bytes.length,...(target?{target}:{})});
    chunks.push(bytes);byteLength+=bytes.length;
    const padding=(4-byteLength%4)%4;chunks.push(Buffer.alloc(padding));byteLength+=padding;
    return view;
  };
  const attributes={};
  for(const [attribute,semantic,type] of [['position','POSITION','VEC3'],['normal','NORMAL','VEC3'],['uv','TEXCOORD_0','VEC2']]){
    const data=geometry.getAttribute(attribute);
    if(!data)continue;
    if(!data.array.every(Number.isFinite))throw new Error('Invalid '+attribute);
    attributes[semantic]=accessors.length;
    const bufferView=addBytes(Buffer.from(data.array.buffer,data.array.byteOffset,data.array.byteLength),34962);
    accessors.push({bufferView,componentType:5126,count:data.count,type,
      ...(attribute==='position'?{min:geometry.boundingBox.min.toArray(),max:geometry.boundingBox.max.toArray()}:{})});
  }
  const primitive={attributes,material:0};
  if(geometry.index){
    const data=geometry.index;
    primitive.indices=accessors.length;
    accessors.push({bufferView:addBytes(Buffer.from(data.array.buffer,data.array.byteOffset,data.array.byteLength),34963),
      componentType:data.array instanceof Uint32Array?5125:5123,count:data.count,type:'SCALAR'});
  }
  const json={asset:{version:'2.0',generator:'EpikBlox hat importer'},scene:0,scenes:[{nodes:[0]}],
    nodes:[{name,mesh:0}],meshes:[{name,primitives:[primitive]}],bufferViews,accessors,materials:[material],extras};
  if(image){
    json.images=[{bufferView:addBytes(image),mimeType:'image/png'}];
    json.textures=[{sampler:0,source:0}];
    json.samplers=[{magFilter:9729,minFilter:9987,wrapS:33071,wrapT:33071}];
  }
  json.buffers=[{byteLength}];
  const raw=Buffer.from(JSON.stringify(json)),header=Buffer.concat([raw,Buffer.alloc((4-raw.length%4)%4,32)]),binary=Buffer.concat(chunks);
  const output=Buffer.alloc(28+header.length+binary.length);
  output.writeUInt32LE(0x46546c67,0);output.writeUInt32LE(2,4);output.writeUInt32LE(output.length,8);
  output.writeUInt32LE(header.length,12);output.writeUInt32LE(0x4e4f534a,16);header.copy(output,20);
  output.writeUInt32LE(binary.length,20+header.length);output.writeUInt32LE(0x004e4942,24+header.length);binary.copy(output,28+header.length);
  writeFileSync(new URL(name+'.glb',directory),output);
  console.log(JSON.stringify({name,bytes:output.length,triangles:(geometry.index?.count||geometry.attributes.position.count)/3,
    min:geometry.boundingBox.min.toArray(),max:geometry.boundingBox.max.toArray()}));
}

const raw=readFileSync(sourcePath,'utf8');
const embedded=raw.match(/Content:\s*"([A-Za-z0-9+/=]+)"/);
if(!embedded)throw new Error('The uploaded hat must include its original texture.');
const image=Buffer.from(embedded[1],'base64');
// Normalize Blockbench's ASCII dialect only in memory for Three's FBX parser.
const source=';'+'-'.repeat(256)+'\n'+raw
  .replace(/^(?:FileId|CreationTime|Creator|References):[^\n]*\n/gm,'')
  .replace(/((?:RelativeFilename|FileName|Filename):\s*)""/g,'$1"CheezHatTexture.png"')
  .replace(/MappingInformationType: "ByVertex"/g,'MappingInformationType: "ByVertice"');
const manager=new T.LoadingManager();
manager.addHandler(/.*/,{path:'',setPath(path){this.path=path;return this;},load(){return new T.Texture();}});
const model=new FBXLoader(manager).parse(new TextEncoder().encode(source).buffer,'');
const meshes=[];model.updateMatrixWorld(true);model.traverse(part=>{if(part.isMesh)meshes.push(part);});
if(meshes.length!==1)throw new Error('Review the importer for a multi-mesh hat.');
const mesh=meshes[0],cheese=mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
cheese.computeBoundingBox();
const center=cheese.boundingBox.getCenter(new T.Vector3()),scale=1.5/(cheese.boundingBox.max.x-cheese.boundingBox.min.x);
cheese.translate(-center.x,-cheese.boundingBox.min.y,-center.z).scale(scale,scale,scale);
// FBX textures use bottom-left UVs; glTF textures use top-left UVs.
const uv=cheese.getAttribute('uv');for(let i=0;i<uv.count;i++)uv.setY(i,1-uv.getY(i));
writeGLB('cheez-hat',cheese,{name:'Original Cheez texture',alphaMode:'MASK',alphaCutoff:.5,
  pbrMetallicRoughness:{baseColorTexture:{index:0},baseColorFactor:[...mesh.material.color.toArray(),1],metallicFactor:0,roughnessFactor:1}},image,
  {source:'User-supplied Cheez Hat.fbx',texturePixelsUnchanged:true});
writeGLB('teapot-hat',createTeapotGeometry(),{name:'Classic teapot',doubleSided:true,
  pbrMetallicRoughness:{baseColorFactor:[.72,.72,.72,1],metallicFactor:0,roughnessFactor:.55}},null,
  {source:'Three.js Utah TeapotGeometry',coversHead:true});
