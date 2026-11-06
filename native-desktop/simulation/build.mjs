import esbuild from 'esbuild';
import path from 'node:path';
import{fileURLToPath}from'node:url';
const root=path.dirname(fileURLToPath(import.meta.url));
await esbuild.build({entryPoints:[path.join(root,'service.mjs')],outfile:process.argv[2],bundle:true,platform:'node',target:'node22',format:'cjs',minify:true,legalComments:'eof',logOverride:{'empty-import-meta':'silent'}});
