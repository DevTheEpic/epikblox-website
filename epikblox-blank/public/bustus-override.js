import * as T from 'three';
import {withAvatarDetails} from './avatar-surfaces.js?v=3';
import {DDSLoader} from 'three/addons/loaders/DDSLoader.js';
import {materialChoices,materialFor} from './avatar-materials.js?v=1';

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

async function fetchFile(url) {
  const response = await fetch(url,{signal:AbortSignal.timeout(15000)});
  if (!response.ok || response.headers.get('content-type')?.includes('text/html')) {
    throw new Error('Could not load '+url);
  }
  return response;
}

function repeatTexture(texture,repeat) {
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.magFilter = T.LinearFilter;
  texture.anisotropy = 4;
  texture.repeat.setScalar(repeat);
  texture.needsUpdate = true;
  return texture;
}

async function loadMaterial(id) {
  if (loaded.has(id)) return loaded.get(id);

  const task = (async () => {
    const choice = materialChoices.find(item => item.id === id);
    if (!choice || id === 'normal') throw new Error('Unknown avatar material');

    const material = new T.MeshPhongMaterial({
      color:choice.color,
      specular:id === 'diamondplate' ? 0x999999 : 0x555555,
      shininess:choice.shininess,
      emissive:choice.color,
      emissiveIntensity:.12
    });

    try {
      if (id === 'diamondplate') {
        const response = await fetchFile('/textures/DPlate_Normal.dds');
        const dds = new DDSLoader().parse(await response.arrayBuffer(),false);
        if (dds.format !== T.RGBAFormat || !dds.mipmaps.length) {
          throw new Error('Invalid diamond-plate normal map');
        }

        const image = dds.mipmaps[0];
        const normal = new T.DataTexture(image.data,image.width,image.height,T.RGBAFormat);
        normal.flipY = true;
        normal.generateMipmaps = true;
        material.normalMap = repeatTexture(normal,choice.repeat);
        material.normalScale.set(.35,-.35);
        material.onBeforeCompile = shader => {
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            vec3 plateDetail = texture2D(normalMap,vNormalMapUv).rgb * 2.0 - 1.0;
            float plateShade = clamp(0.88 + dot(plateDetail.xy,vec2(0.28,-0.28))
              - 0.12 * (1.0 - plateDetail.z),0.48,1.12);
            diffuseColor.rgb *= plateShade;
            totalEmissiveRadiance *= plateShade;`
          );
        };
        material.customProgramCacheKey = () => 'epikblox-diamond-detail-1';
      } else {
        const response = await fetchFile('/textures/2012/'+choice.file);
        const bitmap = await createImageBitmap(await response.blob());
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas.getContext('2d').drawImage(bitmap,0,0);
        bitmap.close();
        const map = new T.CanvasTexture(canvas);
        map.colorSpace = T.SRGBColorSpace;
        material.map = repeatTexture(map,choice.repeat);
        material.emissiveMap = material.map;
      }

      material.name = 'Bustus:'+id;
      return material;
    } catch (error) {
      material.map?.dispose();
      material.normalMap?.dispose();
      material.dispose();
      throw error;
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
    if (!BUSTUS_DIAMOND || id === 'normal') return;

    const bodies = names.map(name => parts[name]).filter(mesh => mesh?.isMesh);
    if (bodies.length !== 6) return;
    const revision = revisions.get(root);
    const material = await loadMaterial(id);
    if (revisions.get(root) !== revision) return;

    root.updateWorldMatrix(true,true);
    const state = {bodies:[],hidden:[]};
    const bodySet = new Set(bodies);
    saved.set(root,state);

    try {
      for (const mesh of bodies) {
        const geometry = tiledGeometry(mesh);
        const bodyMaterial=withAvatarDetails(mesh,material);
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

