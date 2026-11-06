import {assetBytes} from './asset-loading.js';
import * as T from 'three';
import {withAvatarDetails} from './avatar-surfaces.js?v=build-59';
import {materialChoices,materialFor} from './avatar-materials.js?v=build-59';
import {loadWaterNormals,waterUniforms,animateWaterMaterial} from './classic-water.js?v=build-59';

export const BUSTUS_DIAMOND = true;

const names = ['head','torso','leftarm','rightarm','leftleg','rightleg'];
const loaded = new Map();

function tiledGeometry(mesh) {
  const source = mesh.geometry;
  const geometry = source.index ? source.toNonIndexed() : source.clone();
  const positions = geometry.attributes.position;
  const scale = mesh.getWorldScale(new T.Vector3());
  const uv = new Float32Array(positions.count * 2);
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
  const normal = new T.Vector3();

  for (let i = 0; i < positions.count; i += 3) {
    a.fromBufferAttribute(positions,i);
    b.fromBufferAttribute(positions,i+1);
    c.fromBufferAttribute(positions,i+2);
    normal.crossVectors(b.sub(a),c.sub(a));

    const x = Math.abs(normal.x), y = Math.abs(normal.y), z = Math.abs(normal.z);

    for (let j = i; j < i+3; j++) {
      const px = positions.getX(j)*scale.x;
      const py = positions.getY(j)*scale.y;
      const pz = positions.getZ(j)*scale.z;

      if (x > y && x > z) {
        uv[j*2] = -Math.sign(normal.x)*pz;
        uv[j*2+1] = py;
      } else if (y > z) {
        uv[j*2] = px;
        uv[j*2+1] = -Math.sign(normal.y)*pz;
      } else {
        uv[j*2] = Math.sign(normal.z)*px;
        uv[j*2+1] = py;
      }
    }
  }

  geometry.setAttribute('uv',new T.BufferAttribute(uv,2));
  geometry.deleteAttribute('tangent');
  return geometry;
}

async function fetchFile(url) {return new Response(await assetBytes(url));}

function repeatTexture(texture,repeat) {
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.magFilter = T.LinearFilter;
  texture.anisotropy = 4;
  texture.repeat.setScalar(repeat);
  texture.needsUpdate = true;
  return texture;
}

export async function loadClassicMaterial(id) {
  if (loaded.has(id)) return loaded.get(id);

  const task = (async () => {
    const choice=materialChoices.find(item=>item.id===id);
    if(!choice)throw Error('Unknown avatar material');
    const material=new T.MeshPhongMaterial({color:'#ffffff',specular:new T.Color().setScalar(choice.specular),shininess:choice.shininess});
    if(id==='water'){
      // A visible opaque body is ready immediately, including on proxies. The
      // shared original frames replace the flat normal when the image arrives.
      material.normalMap=waterUniforms().epikWaterAtlas.value;
      material.normalMap.repeat.setScalar(choice.repeat);
      material.normalScale.set(.45,-.45);
      material.name='Classic2013:water';
      loadWaterNormals().then(texture=>texture.repeat.setScalar(choice.repeat)).catch(()=>{loaded.delete(id);});
      return animateWaterMaterial(material,()=>waterUniforms().epikWaterAtlas.value);
    }
    async function texture(file,color=false,url=null){
      const response=await fetchFile(url||'/textures/2013/'+file+'.png');
      const bitmap=await createImageBitmap(await response.blob());
      const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;
      const context=canvas.getContext('2d');
      // Keep the original surface detail without shifting the chosen body color.
      if(color)context.filter='grayscale(1)';
      context.drawImage(bitmap,0,0);context.filter='none';bitmap.close();
      const map=new T.CanvasTexture(canvas);if(color)map.colorSpace=T.SRGBColorSpace;
      return repeatTexture(map,choice.repeat);
    }
    try{
      const settled=await Promise.allSettled([texture(id==='normal'||id==='sand'?'plastic-normaldetail':id+'-normal'),id==='normal'?null:texture(id+'-diffuse',true,id==='sand'?'/assets/terrain/sandTop.png':null),['normal','sand'].includes(id)?null:texture(id+'-specular')]);
      if(settled.some(r=>r.status==='rejected')){for(const r of settled)if(r.status==='fulfilled')r.value?.dispose();throw settled.find(r=>r.status==='rejected').reason;}
      const [normal,diffuse,specular]=settled.map(r=>r.value);
      material.normalMap=normal;material.map=diffuse;material.specularMap=specular;
      material.normalScale.set(id==='normal'?.5:1,id==='normal'?-.5:-1);

      material.name='Classic2013:'+id;
      return material;
    }catch(error){
      material.map?.dispose();material.normalMap?.dispose();material.specularMap?.dispose();material.dispose();throw error;
    }
  })();

  loaded.set(id,task);
  task.catch(() => {
    if (loaded.get(id) === task) loaded.delete(id);
  });
  return task;
}

export async function createBustusOverride() {
  const saved = new WeakMap();
  const revisions = new WeakMap();

  function restore(root) {
    revisions.set(root,(revisions.get(root) || 0)+1);
    const state = saved.get(root);
    if (!state) return;
    for (const [mesh,geometry,original,replacement,bodyMaterial] of state.bodies) {
      mesh.geometry = geometry;
      mesh.material = original;
      replacement.dispose();
      if(bodyMaterial!==original)bodyMaterial.dispose();
    }
    for (const [mesh,visible] of state.hidden) mesh.visible = visible;
    saved.delete(root);
  }

  async function apply(root,parts,username,selection) {
    restore(root);
    const id = materialFor(username,selection);
    // Normal keeps the avatar's original smooth plastic, artwork, and geometry.
    if (!BUSTUS_DIAMOND || id === 'normal') return;

    const bodies = names.map(name => parts[name]).filter(mesh => mesh?.isMesh);
    if (bodies.length !== 6) return;
    const revision = revisions.get(root);
    const material = await loadClassicMaterial(id);
    if (revisions.get(root) !== revision) return;

    root.updateWorldMatrix(true,true);
    const state = {bodies:[],hidden:[]};
    const bodySet = new Set(bodies);
    saved.set(root,state);

    try {
      for (const mesh of bodies) {
        const geometry = tiledGeometry(mesh);
        const bodyMaterial=withAvatarDetails(mesh,material);
        bodyMaterial.color.copy(mesh.material.color);
        state.bodies.push([mesh,mesh.geometry,mesh.material,geometry,bodyMaterial]);
        mesh.geometry = geometry;
        mesh.material = bodyMaterial;
      }
      root.traverse(mesh => {
        if (!mesh.isMesh || bodySet.has(mesh) || mesh.userData.gameTool || mesh.userData.avatarAccessory) return;
        state.hidden.push([mesh,mesh.visible]);
        mesh.visible = false;
      });
    } catch (error) {
      restore(root);
      throw error;
    }
  }

  return {apply,restore};
}
