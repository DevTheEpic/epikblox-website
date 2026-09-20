import * as T from 'three';
import {DecalGeometry} from 'three/addons/geometries/DecalGeometry.js';

let textureTask;
const finished = new WeakSet();

async function loadTextures() {
  const image = await new T.ImageLoader().loadAsync('/img/Surfaces.png');

  if (image.height !== image.width * 8 || image.width % 2) {
    throw new Error('Surfaces.png must use the 64x512 strip layout.');
  }

  return [0, 4].map(row => {
    const side = image.width / 2;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = side;

    canvas.getContext('2d').drawImage(
      image, 0, row * side, side, side, 0, 0, side, side
    );

    const texture = new T.CanvasTexture(canvas);
    texture.colorSpace = T.NoColorSpace;
    texture.wrapS = texture.wrapT = T.RepeatWrapping;
    texture.magFilter = T.LinearFilter;
    texture.minFilter = T.LinearMipmapLinearFilter;
    texture.anisotropy = 4;
    return texture;
  });
}

function jointFor(part) {
  if (!part.isSkinnedMesh) return part;

  const {skinIndex, skinWeight} = part.geometry.attributes;
  const totals = new Float64Array(part.skeleton.bones.length);

  for (let i = 0; i < skinIndex.count; i++) {
    for (let j = 0; j < 4; j++) {
      totals[skinIndex.getComponent(i, j)] += skinWeight.getComponent(i, j);
    }
  }

  let best = 0;

  for (let i = 1; i < totals.length; i++) {
    if (totals[i] > totals[best]) best = i;
  }

  return part.skeleton.bones[best];
}

export async function createAvatarSurfaces() {
  textureTask ||= loadTextures().catch(error => {
    textureTask = null;
    throw error;
  });

  const [stud, inlet] = await textureTask;

  return function addAvatarSurfaces(model, parts, geometries = [], materials = []) {
    if (finished.has(model)) return;
    model.updateWorldMatrix(true, true);

    for (const name of ['torso', 'leftarm', 'rightarm', 'leftleg', 'rightleg', 'head']) {
      const part = parts[name];
      if (!part) continue;

      const parent = jointFor(part);
      const box = new T.Box3().setFromObject(part);
      const size = box.getSize(new T.Vector3());
      const center = box.getCenter(new T.Vector3());
      const base = Array.isArray(part.material) ? part.material[0] : part.material;
      const count = name === 'torso' ? 2 : 1;
      const headTile = Math.min(size.x, size.z) * 0.55;
      const inverse = parent.matrixWorld.clone().invert();

      for (const top of name === 'head' ? [false] : [true, false]) {
        const direction = top ? 1 : -1;
        const position = center.clone();
        position.y = top ? box.max.y : box.min.y;

        const geometry = new DecalGeometry(
          part,
          position,
          new T.Euler(-direction * Math.PI / 2, 0, 0),
          new T.Vector3(
            name === 'head' ? headTile : size.x,
            name === 'head' ? headTile : size.z,
            Math.min(size.y * 0.12, size.z * 0.2)
          )
        );

        const normals = geometry.getAttribute('normal');
        const indices = [];

        for (let i = 0; i < normals.count; i += 3) {
          const facing = (
            normals.getY(i) +
            normals.getY(i + 1) +
            normals.getY(i + 2)
          ) / 3;

          if (facing * direction > 0.5) {
            indices.push(i, i + 1, i + 2);
          }
        }

        geometry.setIndex(indices);

        const uv = geometry.getAttribute('uv');

        for (let i = 0; i < uv.count; i++) {
          uv.setX(i, uv.getX(i) * count);
        }

        geometry.applyMatrix4(inverse);

        const material = new T.MeshPhongMaterial({
          map: top ? stud : inlet,
          specular: base.specular || 0x222222,
          shininess: base.shininess ?? 18,
          opacity: base.opacity,
          transparent: base.transparent,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1
        });

        material.color = base.color;

        material.onBeforeCompile = shader => {
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <map_fragment>',
            '#include <map_fragment>\n#ifdef USE_MAP\ndiffuseColor.rgb *= 2.0;\n#endif'
          );
        };

        material.customProgramCacheKey = () => 'epik-avatar-surfaces-1';

        const mesh = new T.Mesh(geometry, material);
        mesh.name = name + (top ? '_studs' : '_inlets');
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;

        parent.add(mesh);
        geometries.push(geometry);
        materials.push(material);
      }
    }

    finished.add(model);
  };
}
