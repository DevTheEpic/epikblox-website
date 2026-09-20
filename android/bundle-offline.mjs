import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import fs from 'node:fs/promises';
// Point EPIK_WEB_DEPS at a node_modules folder containing pinned esbuild, three, and rapier.
const root=path.dirname(fileURLToPath(import.meta.url));
const deps=process.env.EPIK_WEB_DEPS||path.join(root,'node_modules');
const require=createRequire(path.join(deps,'../package.json'));
const {build}=require('esbuild');
const result=await build({entryPoints:[path.join(root,'build/web-source/entry.js')],
  bundle:true,format:'iife',target:'chrome111',minify:true,legalComments:'inline',
  nodePaths:[deps],outfile:path.join(root,'build/offline-assets/www/offline-game.js'),metafile:true});
await fs.writeFile(path.join(root,'build/bundle-meta.json'),JSON.stringify(result.metafile,null,2));
if(Object.values(result.metafile.outputs).some(output=>output.imports.length))throw new Error('Offline bundle still imports remote dependencies.');
console.log('Offline runtime bundled, with no external modules.');
