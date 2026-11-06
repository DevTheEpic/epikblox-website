import * as T from 'three';
import {avatarSurfaceLayout} from './avatar-surfaces.js?v=build-59';
import {triangleOutline,bodyTriangleFace} from './preview-triangle.js?v=build-59';
import {waterSoftwareFrame} from './classic-water.js?v=build-59';

const faces=new WeakMap();
const paddedBodyImages=new WeakSet();
const bodyInset=16;
function surfaceFace(n){const a=[Math.abs(n.x),Math.abs(n.y),Math.abs(n.z)];return a[2]>=a[0]&&a[2]>=a[1]?(n.z<0?1:0):a[0]>=a[1]?(n.x<0?2:3):(n.y>0?4:5);}
export function bodyUV(p,face){return [face===1?.5-p.x:face===2?p.z+.5:face===3?.5-p.z:p.x+.5,face===4?p.z+.5:face===5?.5-p.z:.5-p.y];}
function bodyTexture(mesh,layout,face,seconds){
 const water=mesh.material.name==='Classic2013:water'?waterSoftwareFrame(mesh.material.onBeforeRender?.epikWaterAtlas||mesh.material.normalMap,seconds):null;
 const signature=[mesh.material.color?.getHexString(),mesh.material.map?.uuid,water?.frame,layout.blank,layout.face?.uuid,layout.top?.uuid,layout.bottom?.uuid,layout.shirt?.uuid].join('|');
 let cached=faces.get(mesh);if(!cached||cached.signature!==signature){cached={signature,images:[]};faces.set(mesh,cached);}
 if(cached.images[face])return cached.images[face];
 const canvas=document.createElement('canvas');canvas.width=canvas.height=256;const c=canvas.getContext('2d');
 c.fillStyle='#'+(mesh.material.color?.getHexString()||'aaaaaa');c.fillRect(0,0,256,256);
 const map=water?mesh.material.normalMap:mesh.material.map,mapImage=water?.image||map?.image;
 const shade=()=>{if(mapImage){
  const span=layout.size||new T.Vector3(2,2,1),w=(face<2?span.x:face<4?span.z:span.x)*map.repeat.x,h=(face<4?span.y:span.z)*map.repeat.y;
  c.save();c.globalCompositeOperation='multiply';c.scale(256/Math.max(.01,w)/mapImage.width,256/Math.max(.01,h)/mapImage.height);c.fillStyle=c.createPattern(mapImage,'repeat');c.fillRect(0,0,mapImage.width*w,mapImage.height*h);c.restore();
 }};
 if(!water)shade();
 const rect=layout.rects[face],image=tex=>tex?.image;
 const clothes=tex=>{if(image(tex))c.drawImage(image(tex),rect.x+.5,rect.y+.5,rect.z-1,rect.w-1,0,0,256,256);};
 if(layout.name==='torso'||layout.name.endsWith('leg'))clothes(layout.bottom);
 if(layout.name==='torso'||layout.name.endsWith('arm'))clothes(layout.top);
 if(face===0){
  if(layout.name==='head'&&!layout.blank){const ink=image(layout.face||layout.textures.face);if(ink)c.drawImage(ink,70.4,12.8,115.2,230.4);}
  if(layout.name==='torso'&&image(layout.shirt))c.drawImage(image(layout.shirt),0,0,256,256);
 }
 if(water)shade();
 const padded=document.createElement('canvas');padded.width=padded.height=256+bodyInset*2;const edge=padded.getContext('2d');edge.drawImage(canvas,bodyInset,bodyInset);
 for(const x of [-1,0,1])for(const y of [-1,0,1]){if(!x&&!y)continue;
  edge.drawImage(canvas,x>0?255:0,y>0?255:0,x?1:256,y?1:256,x<0?0:x>0?256+bodyInset:bodyInset,y<0?0:y>0?256+bodyInset:bodyInset,x?bodyInset:256,y?bodyInset:256);
 }
 paddedBodyImages.add(padded);
 return cached.images[face]=padded;
}
function drawTexture(c,image,uv,points){
 const inset=paddedBodyImages.has(image)?bodyInset:0;
 const [p,q,r]=points,[a,b,d]=uv.map(v=>[v[0]*(image.width-inset*2)+inset,v[1]*(image.height-inset*2)+inset]);
 const det=(b[0]-a[0])*(d[1]-a[1])-(d[0]-a[0])*(b[1]-a[1]);if(Math.abs(det)<1e-8)return;
 const x1=q.x-p.x,y1=q.y-p.y,x2=r.x-p.x,y2=r.y-p.y;
 const aa=(x1*(d[1]-a[1])-x2*(b[1]-a[1]))/det,bb=(y1*(d[1]-a[1])-y2*(b[1]-a[1]))/det;
 const cc=(x2*(b[0]-a[0])-x1*(d[0]-a[0]))/det,dd=(y2*(b[0]-a[0])-y1*(d[0]-a[0]))/det;
 c.save();c.clip();c.transform(aa,bb,cc,dd,p.x-aa*a[0]-cc*a[1],p.y-bb*a[0]-dd*a[1]);c.drawImage(image,0,0);c.restore();
}
// Canvas fallback uses the same fitted meshes, face images and clothing records as WebGL.
export function createSoftwareAvatarRenderer(){
 const canvas=document.createElement('canvas'),context=canvas.getContext('2d',{alpha:true});
 if(!context)throw Error('Canvas rendering is unavailable.');
 let ratio=1,width=280,height=400;
 return {domElement:canvas,isSoftwareRenderer:true,setPixelRatio(value){ratio=Math.min(value,1);},
  setSize(w,h){width=w;height=h;canvas.width=w*ratio;canvas.height=h*ratio;},dispose(){canvas.width=canvas.height=1;},
  render(scene,camera){
   scene.updateMatrixWorld(true);camera.updateMatrixWorld(true);const triangles=[],seconds=performance.now()/1000;
   const project=p=>{const v=p.clone().project(camera);return {x:(v.x+1)*width/2,y:(1-v.y)*height/2,z:v.z};};
   scene.traverseVisible(mesh=>{
    if(!mesh.isMesh||mesh.isBatchedMesh)return;
    if(mesh.isSkinnedMesh)mesh.skeleton.update();
    const geometry=mesh.geometry,position=geometry.attributes.position,index=geometry.index,normal=geometry.attributes.epikBodyNormal,body=geometry.attributes.epikBodyPosition;
    const layout=avatarSurfaceLayout(mesh),count=index?index.count:position.count,vertices=new Map();
    const vertex=i=>{if(!vertices.has(i))vertices.set(i,project(mesh.getVertexPosition(i,new T.Vector3()).applyMatrix4(mesh.matrixWorld)));return vertices.get(i);};
    for(let k=0;k<count;k+=3){
     const ids=[0,1,2].map(j=>index?index.getX(k+j):k+j),p=ids.map(vertex);
     if(p.some(v=>v.z< -1||v.z>1))continue;
     const material=Array.isArray(mesh.material)?mesh.material[geometry.groups.find(g=>k>=g.start&&k<g.start+g.count)?.materialIndex||0]:mesh.material;
     if(!material||material.visible===false||material.opacity===0)continue;
     const cross=(p[1].x-p[0].x)*(p[2].y-p[0].y)-(p[1].y-p[0].y)*(p[2].x-p[0].x);
     if(Math.abs(cross)<.001||material.side!==T.DoubleSide&&(cross*(mesh.matrixWorld.determinant()<0?-1:1)>=0)!==(material.side===T.BackSide))continue;
     let image,uv;
     if(layout&&normal&&body){const face=bodyTriangleFace(body,ids);image=bodyTexture(mesh,layout,face,seconds);uv=ids.map(i=>bodyUV(new T.Vector3().fromBufferAttribute(body,i),face));}
     else if(material.map?.image&&geometry.attributes.uv){image=material.map.image;uv=ids.map(i=>{const v=new T.Vector2().fromBufferAttribute(geometry.attributes.uv,i);material.map.transformUv(v);return [v.x,v.y];});}
     triangles.push({p,z:p.reduce((s,v)=>s+v.z,0)/3,image,uv,material});
    }
   });
   context.setTransform(ratio,0,0,ratio,0,0);context.clearRect(0,0,width,height);triangles.sort((a,b)=>b.z-a.z);
   for(const {p,image,uv,material} of triangles){const outline=triangleOutline(p);context.beginPath();context.moveTo(outline[0].x,outline[0].y);for(const point of outline.slice(1))context.lineTo(point.x,point.y);context.closePath();context.globalAlpha=material.opacity??1;
    if(!image){context.fillStyle='#'+(material.color?.getHexString()||'ffffff');context.fill();}
    if(image)drawTexture(context,image,uv,p);
   }
   context.globalAlpha=1;
  }
 };
}
