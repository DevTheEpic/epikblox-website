import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import * as T from 'three';
import {FBXLoader} from 'three/examples/jsm/loaders/FBXLoader.js';
import {GLTFExporter} from 'three/examples/jsm/exporters/GLTFExporter.js';
import {mergeVertices} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
globalThis.FileReader=class {readAsArrayBuffer(blob){blob.arrayBuffer().then(value=>{this.result=value;this.onloadend?.();});}readAsDataURL(blob){blob.arrayBuffer().then(value=>{this.result='data:'+blob.type+';base64,'+Buffer.from(value).toString('base64');this.onloadend?.();});}};
const text=readFileSync(process.argv[2] || 'epikblox-blank/public/assets/epikcola/EpikColaEpikBloxModel.fbx','utf8').replace(/^(?:FileId|CreationTime|Creator|References):.*$/gm,'').replaceAll('MappingInformationType: "ByVertex"','MappingInformationType: "ByVertice"');
const bytes=Buffer.from(';'+' '.repeat(512)+'\n'+text),manager=new T.LoadingManager();manager.addHandler(/\.png$/i,{setPath(path){this.path=path;return this;},load(url){const t=new T.Texture();t.userData.url=url;return t;}});
const source=new FBXLoader(manager).parse(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');source.updateMatrixWorld(true);
const root=new T.Group();root.name='EpikCola';const images=new Map();
const bounds=new T.Box3().setFromObject(source),pivot=bounds.getCenter(new T.Vector3()),scale=1.5/bounds.getSize(new T.Vector3()).y;
console.log({sourceBounds:[bounds.min.toArray(),bounds.max.toArray()],scale});
source.traverse(object=>{
 if(!object.isMesh)return;
 const geometry=object.geometry.clone().applyMatrix4(object.matrixWorld);geometry.translate(-pivot.x,-pivot.y,-pivot.z);geometry.scale(scale,scale,scale);
 const uv=geometry.attributes.uv;if(uv)for(let i=0;i<uv.count;i++)uv.setY(i,1-uv.getY(i));
 for(const attribute of Object.values(geometry.attributes))if(!Array.from(attribute.array).every(Number.isFinite))throw new Error('Invalid attribute in '+object.name);
 const materials=[].concat(object.material).map(m=>{if(m.map)images.set(m.name,Buffer.from(m.map.userData.url.split(',')[1],'base64'));const result=new T.MeshStandardMaterial({color:m.color,roughness:1,metalness:0,side:T.DoubleSide});result.name=m.name;return result;});
 const mesh=new T.Mesh(mergeVertices(geometry),Array.isArray(object.material)?materials:materials[0]);mesh.name=object.name;root.add(mesh);
});
const data=Buffer.from(await new GLTFExporter().parseAsync(root,{binary:true})),jsonLength=data.readUInt32LE(12),json=JSON.parse(data.subarray(20,20+jsonLength).toString()),bin=data.subarray(28+jsonLength);
const chunks=[bin];let offset=bin.length;json.images=[];json.textures=[];json.samplers=[{magFilter:9728,minFilter:9984,wrapS:10497,wrapT:10497}];
for(const [name,image] of images){const view=json.bufferViews.length,index=json.images.length;json.bufferViews.push({buffer:0,byteOffset:offset,byteLength:image.length});json.images.push({name,mimeType:'image/png',bufferView:view});json.textures.push({source:index,sampler:0});chunks.push(image);offset+=image.length;const padding=(4-offset%4)%4;if(padding){chunks.push(Buffer.alloc(padding));offset+=padding;}
 for(const material of json.materials.filter(m=>m.name===name)){material.pbrMetallicRoughness.baseColorTexture={index};material.alphaMode='MASK';material.alphaCutoff=.5;}
}
json.buffers[0].byteLength=offset;const raw=Buffer.from(JSON.stringify(json)),jsonPad=Buffer.concat([raw,Buffer.alloc((4-raw.length%4)%4,32)]),binary=Buffer.concat(chunks),out=Buffer.alloc(28+jsonPad.length+binary.length);out.writeUInt32LE(0x46546c67,0);out.writeUInt32LE(2,4);out.writeUInt32LE(out.length,8);out.writeUInt32LE(jsonPad.length,12);out.writeUInt32LE(0x4e4f534a,16);jsonPad.copy(out,20);out.writeUInt32LE(binary.length,20+jsonPad.length);out.writeUInt32LE(0x004e4942,24+jsonPad.length);binary.copy(out,28+jsonPad.length);
const path='epikblox-blank/public/assets/epikcola/epikcola.glb';mkdirSync('epikblox-blank/public/assets/epikcola',{recursive:true});writeFileSync(path,out);console.log(JSON.stringify({path,bytes:out.length,meshes:json.meshes.map(m=>m.name),embeddedTextures:json.images.length,pivot:pivot.toArray()}));
