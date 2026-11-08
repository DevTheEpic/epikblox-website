import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createTeapotHazardGeometry} from '../epikblox-blank/public/teapot-geometry.js';

// Use the same normalized Utah teapot as the browser. EPT is the existing
// native interleaved mesh format consumed by ep_ept.
export async function prepareHazardMesh(destination) {
  const source = createTeapotHazardGeometry();
  const mesh = source.toNonIndexed();
  const {position, normal, uv} = mesh.attributes;
  const stride = 21;
  const data = Buffer.alloc(8 + position.count * stride * 4);
  data.write('EPT1');
  data.writeUInt32LE(position.count, 4);
  for (let i = 0; i < position.count; i++) {
    const values = [position.getX(i), position.getY(i), position.getZ(i),
      normal.getX(i), normal.getY(i), normal.getZ(i), uv.getX(i), uv.getY(i)];
    for (let j = 0; j < values.length; j++) data.writeFloatLE(values[j], 8 + 4*(i*stride+j));
  }
  await writeFile(join(destination, 'teapot-hazard.ept'), data);
  mesh.dispose();
  source.dispose();
}
