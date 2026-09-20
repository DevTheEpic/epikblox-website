import {cp, mkdir, readFile, rm} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const serviceRoot = dirname(fileURLToPath(import.meta.url));

// Render installs only this service directory. All site source assets are kept
// in public; browser libraries come from the service's pinned npm dependencies.
export async function buildSite({root = serviceRoot, dependencies = join(root, 'node_modules')} = {}) {
  const vendor = join(root, 'public/vendor');
  const three = join(dependencies, 'three');
  const rapier = join(dependencies, '@dimforge/rapier3d-compat');
  const versions = await Promise.all([
    readFile(join(three, 'package.json'), 'utf8').then(JSON.parse),
    readFile(join(rapier, 'package.json'), 'utf8').then(JSON.parse)
  ]);
  if (versions[0].version !== '0.180.0' || versions[1].version !== '0.19.0') {
    throw new Error('The website requires pinned Three 0.180.0 and Rapier 0.19.0 dependencies.');
  }
  await rm(vendor, {recursive:true, force:true});
  await mkdir(join(vendor, 'three/build'), {recursive:true});
  await mkdir(join(vendor, 'rapier'), {recursive:true});
  await Promise.all([
    cp(join(three, 'build/three.module.js'), join(vendor, 'three/build/three.module.js')),
    cp(join(three, 'build/three.core.js'), join(vendor, 'three/build/three.core.js')),
    cp(join(three, 'examples/jsm'), join(vendor, 'three/examples/jsm'), {recursive:true}),
    cp(join(three, 'LICENSE'), join(vendor, 'three/LICENSE')),
    // The compatibility entry point embeds its WASM, so no CDN or cross-origin
    // WASM loader is involved. Include the source map for browser diagnostics.
    cp(join(rapier, 'rapier.mjs'), join(vendor, 'rapier/rapier.mjs')),
    cp(join(rapier, 'rapier.mjs.map'), join(vendor, 'rapier/rapier.mjs.map')),
    cp(join(rapier, 'package.json'), join(vendor, 'rapier/package.json'))
  ]);
  return {three:versions[0].version, rapier:versions[1].version};
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const versions = await buildSite();
  console.log(`Prepared local browser libraries: Three ${versions.three}, Rapier ${versions.rapier}.`);
}
