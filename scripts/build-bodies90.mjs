// Restore release88's rounded meshes; widen only the legs to their full original width.
import fs from 'node:fs/promises';
import {Group,Mesh,MeshStandardMaterial,LatheGeometry,Vector2,Vector3,BufferAttribute} from 'three';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import {loadAvatarGLB} from '../src/avatar-svg.js';
import {encodeGLB} from './modern-r6-movement.mjs';
globalThis.FileReader=class {readAsArrayBuffer(b){b.arrayBuffer().then(v=>{this.result=v;this.onloadend?.();});}readAsDataURL(b){b.arrayBuffer().then(v=>{this.result='data:'+b.type+';base64,'+Buffer.from(v).toString('base64');this.onloadend?.();});}};
function headGeometry(old){old.computeBoundingBox();const box=old.boundingBox,size=box.getSize(new Vector3()),c=box.getCenter(new Vector3()),profile=[[0,-.5],[.29,-.495],[.42,-.46],[.485,-.39],[.5,-.29],[.5,.24],[.492,.32],[.465,.39],[.41,.445],[.32,.478],[.20,.495],[0,.5]];const g=new LatheGeometry(profile.map(([r,y])=>new Vector2(r*size.x,y*size.y)),48);g.scale(1,1,size.z/size.x);g.translate(c.x,c.y,c.z);const count=g.attributes.position.count,idx=new Uint16Array(count*4),w=new Float32Array(count*4);for(let i=0;i<count;i++){idx[i*4]=old.attributes.skinIndex.getX(0);w[i*4]=1;}g.setAttribute('skinIndex',new BufferAttribute(idx,4));g.setAttribute('skinWeight',new BufferAttribute(w,4));g.setAttribute('_epikclothinguv',new BufferAttribute(new Float32Array(count*3),3));return g;}
function customAttributes(g){if(g.attributes._epikclothinguv){g.setAttribute('epikclothinguv',g.attributes._epikclothinguv);g.deleteAttribute('_epikclothinguv');}}
const checker=await fs.readFile('reference/bodies89/test-checker.png');
function embeddedChecker(bytes){const length=bytes.readUInt32LE(12),j=JSON.parse(bytes.subarray(20,20+length)),b=bytes.subarray(28+length),padded=Buffer.alloc(Math.ceil(checker.length/4)*4);checker.copy(padded);j.bufferViews.push({buffer:0,byteOffset:b.length,byteLength:checker.length});j.images=[{bufferView:j.bufferViews.length-1,mimeType:'image/png'}];j.samplers=[{magFilter:9728,minFilter:9728,wrapS:33071,wrapT:33071}];j.textures=[{source:0,sampler:0}];for(const node of j.nodes)if(node.mesh!==undefined&&node.name.toLowerCase()!=='head')j.materials[j.meshes[node.mesh].primitives[0].material].pbrMetallicRoughness.baseColorTexture={index:0};j.buffers[0].byteLength=b.length+padded.length;return encodeGLB(j,Buffer.concat([b,padded]));}

await fs.mkdir('dist/assets/bodies90',{recursive:true});
for(const rig of ['r6','r15']){
 const g=await loadAvatarGLB(await fs.readFile('reference/bodies88/'+rig+'.glb')),scene=new Group();scene.userData={epikPackageRig:rig.toUpperCase(),epikPackageRevision:90};
 g.scene.traverse(m=>{if(!m.isMesh)return;let geom=m.geometry.clone();const name=m.name.toLowerCase(),head=name==='head',torso=name==='torso',leg=name.includes('leg');geom.computeBoundingBox();const c=geom.boundingBox.getCenter(new Vector3()),p=geom.attributes.position;
 if(head)geom=headGeometry(geom);else{for(let i=0;i<p.count;i++){const taper=torso?.94+.12*(p.getY(i)-geom.boundingBox.min.y)/(geom.boundingBox.max.y-geom.boundingBox.min.y):1;p.setX(i,c.x+(p.getX(i)-c.x)*(torso?1.04:leg?1:rig==='r15'?.94:.96)*taper);p.setZ(i,c.z+(p.getZ(i)-c.z)*(torso?1.10:1.04));}geom.computeVertexNormals();}
 m.geometry=geom;customAttributes(geom);
 // Keep the preserved clothing projection on the rounded contours. The GLB
 // image convention is the reverse V of the shader's classic clothing template.
 if(rig==='r15'&&!head){const uv=geom.attributes.uv,native=geom.attributes.epikclothinguv;for(let i=0;i<uv.count;i++)uv.setXY(i,native.getX(i),1-native.getY(i));}
 const part=new Mesh(geom.clone(),new MeshStandardMaterial({color:head?'#a3a3a3':'#ffffff',roughness:.8}));part.name=m.name;scene.add(part);
 });
 const bytes=Buffer.from(await new GLTFExporter().parseAsync(g.scene,{binary:true,animations:g.animations}));
 if(rig==='r6'){await fs.writeFile('src/Avatar-2008.glb',bytes);await fs.writeFile('dist/src/Avatar-2008.glb',bytes);}else{await fs.writeFile('dist/assets/avatar/r15/Avatar-R15.glb',bytes);await fs.writeFile('dist/assets/bodies90/base2.glb',embeddedChecker(Buffer.from(await new GLTFExporter().parseAsync(scene,{binary:true}))));}
}
console.log('Restored rounded release88 contours with full-width legs, original joints and clothing coordinates');
