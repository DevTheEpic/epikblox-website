import {build} from 'esbuild';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
export async function buildPrivateEditor(output=join(root,'dist')) {
  for(const [entry,out] of [['src/build-client.js','build/client.js'],['src/community-client.js','community/client.js']])await build({entryPoints:[join(root,entry)],bundle:true,format:'esm',platform:'browser',target:'es2022',minify:true,outfile:join(output,out),legalComments:'inline',plugins:[{name:'versioned-local-modules',setup(b){b.onResolve({filter:/\?v=/},args=>({path:resolve(args.resolveDir,args.path.split('?')[0])}));}}]});
}
