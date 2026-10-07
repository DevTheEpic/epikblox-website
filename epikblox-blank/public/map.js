import {containingModelParts,pointInsidePart} from './inside-models.js';
import * as T from 'three';
import {createMapVisibility} from './map-visibility.js?v=2';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {createTeapotHazardGeometry} from './teapot-geometry.js';

export async function addMap(scene,map,onProgress=()=>{},anisotropy=4) {
  const image=await new T.ImageLoader()
    .loadAsync('/img/Surfaces.png?v=4');

  if(image.height!==image.width*8) {
    throw new Error('Surfaces.png must use the 1:8 strip layout.');
  }

  function tile(section) {
    const canvas=document.createElement('canvas');
    canvas.width=image.width;
    canvas.height=image.height/4;

    canvas.getContext('2d').drawImage(
      image,
      0,section*canvas.height,
      canvas.width,canvas.height,
      0,0,canvas.width,canvas.height
    );

    const texture=new T.CanvasTexture(canvas);
    texture.wrapS=texture.wrapT=T.RepeatWrapping;
    texture.colorSpace=T.NoColorSpace;
    texture.magFilter=T.LinearFilter;
    texture.minFilter=T.LinearMipmapLinearFilter;
    texture.anisotropy=anisotropy;
    return texture;
  }

  const studs=tile(0);
  const inlets=tile(1);
  const groups=new Map();
  const meshes=[];
  const instances=new Map(), moving=new Map();
  const originalLength=map.parts.length,dynamic=new Map();
  let partId=0;

  const boxes=new Map();
  const sphere=new T.SphereGeometry(0.5,20,12).toNonIndexed();
  const cylinder=new T.CylinderGeometry(0.5,0.5,1,20).toNonIndexed();
  const cylinderX=cylinder.clone().rotateZ(Math.PI/2);

  const matrix=new T.Matrix4();
  const position=new T.Vector3();
  const rotation=new T.Quaternion();
  const scale=new T.Vector3();

  function add(geometry,part,kind) {
    const alpha=part.alpha??1;
    const cast=Math.max(...part.s)<=128;
    const key=alpha+'|'+kind+'|'+(cast?1:0);

    if(!groups.has(key)) {
      const material=new T.MeshPhongMaterial({
        color:0xffffff,
        shininess:35,
        specular:0x777777,
        transparent:alpha<1,
        opacity:alpha,
        depthWrite:alpha===1,
        map:kind===3?studs:kind===4?inlets:null,
        bumpMap:kind===3?studs:kind===4?inlets:null,bumpScale:.12
      });

      if(kind) {
        material.onBeforeCompile=shader=>{
          shader.fragmentShader=shader.fragmentShader.replace(
            '#include <map_fragment>',
            '#ifdef USE_MAP\nfloat height=texture2D(map,vMapUv).r;\ndiffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.0),smoothstep(.69,.75,height)*.22);\n#endif'
          );
        };

        material.customProgramCacheKey=()=> 'epik-surfaces-unlit-2';
      }

      groups.set(key,{geometries:[],ids:[],material,cast});
    }

    groups.get(key).ids.push(partId);
    groups.get(key).geometries.push(
      geometry.applyMatrix4(matrix)
    );
  }

  for(const [id,part] of map.parts.entries()) {
    partId=id;
    if(id%64===0){onProgress(id);await new Promise(resolve=>requestAnimationFrame(resolve));}
    if(part.alpha<=0)continue;

    const shape=part.visualShape??part.shape;
    const s=part.visualSize||part.s;

    position.fromArray(part.visualPosition||part.p);
    rotation.fromArray(part.q);
    scale.fromArray(s);
    matrix.compose(position,rotation,scale);

    if(shape!==1) {
      add(
        (shape===0?sphere:shape===2?cylinderX:cylinder).clone(),
        part,0
      );
      continue;
    }

    const key=s.join(',');
    if(!boxes.has(key)) {
      boxes.set(key,new RoundedBoxGeometry(...s,1,Math.min(0.065,Math.min(...s)*0.12)));
    }
    const box=boxes.get(key);
    matrix.compose(position,rotation,scale.setScalar(1));

    for(let face=0;face<6;face++) {
      const {start,count}=box.groups[face];
      const geometry=new T.BufferGeometry();

      for(const name of ['position','normal','uv']) {
        const attribute=box.getAttribute(name);

        geometry.setAttribute(name,new T.BufferAttribute(
          attribute.array.slice(
            start*attribute.itemSize,
            (start+count)*attribute.itemSize
          ),
          attribute.itemSize
        ));
      }

      const uv=geometry.getAttribute('uv');
      const vertices=geometry.getAttribute('position');
      for(let i=0;i<uv.count;i++) {
        const x=vertices.getX(i), y=vertices.getY(i), z=vertices.getZ(i);
        const u=face===0?-z:face===1?z:face===5?-x:x;
        const v=face===2?-z:face===3?z:y;
        const width=face<2?s[2]:s[0];
        const height=face===2||face===3?s[2]:s[1];
        uv.setXY(i,(u+width/2)/2,(v+height/2)/4);
      }

      add(geometry,part,part.surfaces?.[face]??(face===2?3:face===3?4:0));
    }
  }

  onProgress(map.parts.length);
  const bindMatrices=map.parts.map(part=>new T.Matrix4().compose(
    new T.Vector3().fromArray(part.p),new T.Quaternion().fromArray(part.q),new T.Vector3(1,1,1)
  ));
  for(const {geometries,ids,material,cast} of groups.values()) {
    const byPart=new Map();
    for(let i=0;i<geometries.length;i++) {
      if(!byPart.has(ids[i]))byPart.set(ids[i],[]);
      byPart.get(ids[i]).push(geometries[i]);
    }
    let vertexCount=0;
    const combined=[];
    for(const [id,faces] of byPart) {
      const geometry=mergeGeometries(faces);
      faces.forEach(face=>face.dispose());
      geometry.applyMatrix4(bindMatrices[id].clone().invert());
      geometry.computeBoundingBox();geometry.computeBoundingSphere();
      vertexCount+=geometry.getAttribute('position').count;
      combined.push({id,geometry});
    }
    const mesh=new T.BatchedMesh(combined.length,vertexCount,0,material);
    mesh.perObjectFrustumCulled=true;
    mesh.frustumCulled=false;
    mesh.sortObjects=material.transparent;
    mesh.castShadow=cast&&!material.transparent;mesh.receiveShadow=true;
    mesh.userData.worldShadowReceiver=true;
    mesh.onBeforeShadow=(renderer,object,camera,shadowCamera,geometry,depthMaterial,group)=>mesh.onBeforeRender(renderer,null,shadowCamera,geometry,depthMaterial,group);
    for(const {id,geometry} of combined) {
      const instance=mesh.addInstance(mesh.addGeometry(geometry));
      mesh.setMatrixAt(instance,bindMatrices[id]);
      mesh.setColorAt(instance,new T.Color(map.parts[id].color));
      if(!instances.has(id))instances.set(id,[]);
      instances.get(id).push({mesh,instance});
      geometry.dispose();
    }
    scene.add(mesh);meshes.push(mesh);
  }
  for(const geometry of boxes.values())geometry.dispose();
  sphere.dispose();cylinder.dispose();cylinderX.dispose();
  const transform=new T.Matrix4(),unitScale=new T.Vector3(1,1,1);
  function write(id,item) {
    transform.compose(item.position,item.rotation,unitScale);
    for(const {mesh,instance} of instances.get(id)||[])mesh.setMatrixAt(instance,transform);
    const mesh=dynamic.get(id);if(mesh){mesh.position.copy(item.position);mesh.quaternion.copy(item.rotation);}
  }
  const visibility=createMapVisibility(map,(id,visible)=>{
    for(const {mesh,instance} of instances.get(id)||[])mesh.setVisibleAt(instance,visible&&!moving.get(id)?.hidden);
  });
  return {
    meshes,
    visibility,
    contains(point){return map.parts.some((part,id)=>pointInsidePart(point,part,moving.get(id)));},
    hideContaining(points){
      const restore=[];
      for(const id of containingModelParts(map,points,moving)){
        for(const {mesh,instance} of instances.get(id)||[]){const visible=mesh.getVisibleAt(instance);mesh.setVisibleAt(instance,false);restore.push(()=>mesh.setVisibleAt(instance,visible));}
        const mesh=dynamic.get(id);if(mesh){const visible=mesh.visible;mesh.visible=false;restore.push(()=>{mesh.visible=visible;});}
      }
      return ()=>{for(const reset of restore)reset();};
    },
    apply(states,instant=false) {
      for(const state of states||[]) {
        const part=map.parts[state.id];if(!part)continue;
        visibility.invalidate(state.id);
        if(state.definition&&state.id>=originalLength&&dynamic.get(state.id)?.userData.definition!==JSON.stringify(state.definition)) {
          const previous=dynamic.get(state.id);
          if(previous){previous.removeFromParent();previous.geometry.dispose();previous.material.dispose();}
          const d=state.definition;
          const teapot=map.gameId==='teapots-of-doom'&&d.name==='Teapot'&&d.group==='Teapots';
          const geometry=teapot?createTeapotHazardGeometry():d.shape===0?new T.SphereGeometry(.5,16,12):d.shape===1?new T.BoxGeometry(1,1,1):new T.CylinderGeometry(.5,.5,1,16);
          if(!teapot&&d.shape===2)geometry.rotateZ(Math.PI/2);
          const mesh=new T.Mesh(geometry,new T.MeshPhongMaterial({color:d.color,shininess:18,side:teapot?T.DoubleSide:T.FrontSide}));
          mesh.castShadow=d.alpha===undefined||d.alpha>=1;
          mesh.userData.worldShadowReceiver=true;
          mesh.scale.fromArray(d.s);mesh.position.fromArray(d.p);mesh.quaternion.fromArray(d.q);
          mesh.receiveShadow=true;mesh.userData.definition=JSON.stringify(d);scene.add(mesh);dynamic.set(state.id,mesh);moving.delete(state.id);
        }
        let item=moving.get(state.id);
        if(!item) {
          const position=new T.Vector3().fromArray(part.p),rotation=new T.Quaternion().fromArray(part.q);
          item={position,rotation,p:position.clone(),q:rotation.clone(),hidden:false};moving.set(state.id,item);
        }
        item.hidden=!!state.gone;
        for(const {mesh,instance} of instances.get(state.id)||[])mesh.setVisibleAt(instance,!item.hidden);
        const created=dynamic.get(state.id);if(created)created.visible=!item.hidden;
        if(state.color){
          for(const {mesh,instance} of instances.get(state.id)||[])mesh.setColorAt(instance,new T.Color(state.color));
          created?.material.color.set(state.color);
        }
        if(!item.hidden) {
          item.p.fromArray(state.p);item.q.fromArray(state.q).normalize();
          if(instant||item.position.distanceToSquared(item.p)>400) {
            item.position.copy(item.p);item.rotation.copy(item.q);write(state.id,item);
          }
        }
      }
    },
    update(dt,camera) {
      const alpha=1-Math.exp(-25*dt);
      for(const [id,item] of moving) {
        if(item.hidden)continue;
        if(item.position.distanceToSquared(item.p)<1e-8&&item.rotation.angleTo(item.q)<1e-5)continue;
        item.position.lerp(item.p,alpha);item.rotation.slerp(item.q,alpha);write(id,item);
      }
      if(camera)visibility.update(camera.position);
    },
    reset() {
      visibility.reset();
      for(const id of moving.keys())for(const {mesh,instance} of instances.get(id)||[]) {
        mesh.setMatrixAt(instance,bindMatrices[id]);mesh.setVisibleAt(instance,true);
        mesh.setColorAt(instance,new T.Color(map.parts[id].color));
      }
      for(const mesh of dynamic.values()){mesh.removeFromParent();mesh.geometry.dispose();mesh.material.dispose();}
      dynamic.clear();
      moving.clear();
    }
  };
}
