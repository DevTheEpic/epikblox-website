import esbuild from 'esbuild';
await esbuild.build({entryPoints:[new URL('./service.mjs',import.meta.url).pathname],outfile:process.argv[2],bundle:true,platform:'node',target:'node22',format:'cjs',minify:true,legalComments:'eof'});
