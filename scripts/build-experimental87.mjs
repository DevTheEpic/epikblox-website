import fs from 'node:fs/promises';
import {loadAvatarGLB} from '../src/avatar-svg.js';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import {Group,Mesh,MeshStandardMaterial,Vector3} from 'three';
// GLTFExporter uses FileReader to encode its binary buffer in Node.
globalThis.FileReader=class {readAsArrayBuffer(blob){blob.arrayBuffer().then(b=>{this.result=b;this.onloadend?.();});}readAsDataURL(blob){blob.arrayBuffer().then(b=>{this.result='data:'+blob.type+';base64,'+Buffer.from(b).toString('base64');this.onloadend?.();});}};
for(const [name,rig,path] of [['base1','R6','src/Avatar-2008.glb'],['base2','R15','dist/assets/avatar/r15/Avatar-R15.glb']]){
 const gltf=await loadAvatarGLB(await fs.readFile(path)),scene=new Group();scene.userData={epikPackageRig:rig};gltf.scene.updateMatrixWorld(true);
 gltf.scene.traverse(m=>{if(!m.isMesh)return;const g=m.geometry.clone();g.applyMatrix4(m.matrixWorld);g.computeBoundingBox();const center=g.boundingBox.getCenter(new Vector3()),p=g.attributes.position;
 // Keep height and joint locations, with a slimmer silhouette and deeper torso.
 const head=m.name.toLowerCase()==='head',torso=m.name.toLowerCase()==='torso';
 const sx=head?.97:torso?1.04:rig==='R15'?.94:.96,sz=head?.97:torso?1.10:1.04;
 for(let i=0;i<p.count;i++){const taper=torso?(.94+.12*(p.getY(i)-g.boundingBox.min.y)/(g.boundingBox.max.y-g.boundingBox.min.y)):1;p.setX(i,center.x+(p.getX(i)-center.x)*sx*taper);p.setZ(i,center.z+(p.getZ(i)-center.z)*sz);}
 if(g.attributes._epikclothinguv){g.setAttribute("epikclothinguv",g.attributes._epikclothinguv);g.deleteAttribute("_epikclothinguv");}
 g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();
 const part=new Mesh(g,new MeshStandardMaterial({color:head?'#f5cd30':torso?'#0d69ac':m.name.toLowerCase().includes('leg')?'#4b974b':'#f5cd30'}));part.name=m.name;scene.add(part);
 });
 const bytes=await new GLTFExporter().parseAsync(scene,{binary:true});await fs.mkdir('dist/assets/experimental87',{recursive:true});await fs.writeFile('dist/assets/experimental87/'+name+'.glb',Buffer.from(bytes));console.log(name,bytes.byteLength);
}
