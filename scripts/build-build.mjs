import {build} from 'esbuild';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
export async function buildPrivateEditor(output=join(root,'dist')) {
  await build({entryPoints:[join(root,'src/avatar-svg.js')],bundle:true,format:'esm',platform:'node',target:'node22',external:['three','three/*'],outfile:join(root,'multiplayer-server/generated/avatar-svg.js'),legalComments:'inline'});
  for(const [entry,out] of [['epikblox-blank/public/capture-hud.js','capture-hud.js'],['src/build-client.js','build/client.js'],['epikblox-blank/public/avatar-preview.js','avatar-preview.js'],['epikblox-blank/public/game.js','game.js']])await build({entryPoints:[join(root,entry)],bundle:true,format:'esm',platform:'browser',target:'es2022',minify:true,outfile:join(output,out),legalComments:'inline',plugins:[{name:'versioned-local-modules',setup(b){b.onResolve({filter:/^\//},args=>args.kind==='entry-point'?null:({path:args.path,external:true}));b.onResolve({filter:/\?v=/},args=>({path:resolve(args.resolveDir,args.path.split('?')[0])}));}}]});
}
