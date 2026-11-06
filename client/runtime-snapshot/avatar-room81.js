import * as T from 'three';
const BASE='/assets/avatar/room81/';
export function decodeGeometry(buffer,group){const floats=new Float32Array(buffer,group.offset,group.count*11),g=new T.BufferGeometry();for(const [name,size,off]of [['position',3,0],['normal',3,3],['uv',2,6],['color',3,8]]){const a=new Float32Array(group.count*size);for(let i=0;i<group.count;i++)for(let k=0;k<size;k++)a[i*size+k]=floats[i*11+off+k];g.setAttribute(name,new T.BufferAttribute(a,size));}g.computeBoundingSphere();return g;}
export async function attachAvatarRoom(view,{signal,fetcher=fetch}={}){
 // Canvas cannot depth-sort the overlapping room geometry correctly. Retain
 // the original room photograph on that renderer, with interactive avatar.
 if(view.renderer.isSoftwareRenderer)return {mode:'image-fallback',dispose(){}};
 if(!view.scene||!view.setCamera)throw Error('Avatar room renderer unavailable');
 const dataResponse=await fetcher(BASE+'room.json',{signal});if(!dataResponse.ok)throw Error('Room unavailable');const data=await dataResponse.json();
 const binaryResponse=await fetcher(BASE+'room.bin',{signal});if(!binaryResponse.ok)throw Error('Room mesh unavailable');const buffer=await binaryResponse.arrayBuffer();signal?.throwIfAborted();
 const room=new T.Group();room.name='OriginalGoldenAvatarRoom';room.rotation.y=-Math.PI/2;
 const textures=new Map(),geometry=[],materials=[];let disposed=false;const oldCamera=view.camera,oldBackground=view.scene.background;
 const lights=view.scene.children.filter(x=>x.isLight).map(x=>[x,x.intensity]);
 const dispose=()=>{if(disposed)return;disposed=true;room.removeFromParent();geometry.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());lights.forEach(([l,i])=>l.intensity=i);view.scene.background=oldBackground;if(view.camera!==oldCamera)view.setCamera(oldCamera);};
 try{
  const loader=new T.TextureLoader();await Promise.all([...new Set(data.groups.map(x=>x.map).filter(Boolean))].map(async id=>{const t=await loader.loadAsync(BASE+id+'.png');if(disposed||signal?.aborted){t.dispose();return;}t.colorSpace=T.SRGBColorSpace;t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=2;textures.set(id,t);}));signal?.throwIfAborted();
  for(const group of data.groups){const g=decodeGeometry(buffer,group),m=new T.MeshLambertMaterial({map:textures.get(group.map)||null,vertexColors:true,opacity:group.alpha,transparent:group.alpha<1||group.overlay,depthWrite:!group.overlay,polygonOffset:group.overlay,polygonOffsetFactor:-1,polygonOffsetUnits:-1});geometry.push(g);materials.push(m);const mesh=new T.Mesh(g,m);mesh.renderOrder=group.overlay?1:0;room.add(mesh);}
  room.add(new T.AmbientLight(0xffe9c4,.35));lights.forEach(([l])=>l.intensity=l.isHemisphereLight?1.3:.8);
  const light=new T.PointLight(0xffce8b,4,25,1);light.position.set(0,6,0);room.add(light);view.scene.add(room);view.scene.background=new T.Color('#b18d57');
  const camera=new T.PerspectiveCamera(42,1,.05,150);camera.position.set(-1.2,1.1,13.5);camera.lookAt(0,0,0);view.setCamera(camera);const c=view.controls;c.target.set(0,0,0);c.enablePan=false;c.enableZoom=true;c.autoRotate=false;c.minDistance=5.5;c.maxDistance=14;c.minPolarAngle=.65;c.maxPolarAngle=1.8;c.update();view.resize();return {mode:'full-scene',room,dispose};
 }catch(error){dispose();throw error;}
}
