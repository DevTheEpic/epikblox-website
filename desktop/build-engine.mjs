import {cp,mkdir,rm,readdir,readFile,writeFile,stat,copyFile} from 'node:fs/promises';
import {resolve,join,extname,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {build} from 'esbuild';
const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,'..'),output=join(here,'engine'),source=join(here,'.engine-source');
await rm(output,{recursive:true,force:true});await rm(source,{recursive:true,force:true});await mkdir(output,{recursive:true});
await cp(join(root,'epikblox-blank/public'),source,{recursive:true});
// Local scripts share one Three runtime through the import map, instead of
// loading another copy hidden inside the game bundle.
await cp(join(root,'dist'),output,{recursive:true,filter:p=>!p.includes('/download')&&!/\.(?:exe|apk|yml|blockmap)$/.test(p)&&!p.endsWith('/download/windows.json')});
// These pages are rendered by the Worker online. Bundle the same templates;
// their API calls still enforce all real account and editor permissions.
const {presentationAssets}=await import('../src/site-presentation.js');
const {renderAdminPage}=await import('../src/admin-page.js');
const {renderBuildPage}=await import('../src/build-page.js');
const {appealsPage}=await import('../src/appeals.js');
const pages={'banned':`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Account Banned - EpikBlox</title><link rel="stylesheet" href="/moderation.css">${presentationAssets}</head><body><main><h1>Account Banned</h1><p id="ban-status">Loading account status…</p><dl><dt>Reason</dt><dd id="ban-reason"></dd><dt>Moderator note</dt><dd id="ban-note"></dd></dl><a href="/appeals">Appeal this account or IP ban</a><p><a href="/home">Home</a></p></main><script type="module" src="/desktop-ban.js"></script></body></html>`,'admin':renderAdminPage({username:''}),'build':renderBuildPage(),'appeals':await appealsPage().text()};
for(const [route,text] of Object.entries(pages)){await mkdir(join(output,route),{recursive:true});await writeFile(join(output,route,'index.html'),text);}
await writeFile(join(output,'desktop-ban.js'),`fetch('/api/me',{cache:'no-store'}).then(r=>r.json()).then(data=>{if(!data.banned){location.replace('/home');return;}document.getElementById('ban-status').textContent='Your account or network is restricted.';document.getElementById('ban-reason').textContent=data.ban?.reason||'';document.getElementById('ban-note').textContent=data.ban?.note||'No additional note.';}).catch(()=>{document.getElementById('ban-status').textContent='Could not load account status. Reconnect and try again.';});`);
await build({entryPoints:[join(root,'src/community-game-page.js')],bundle:true,platform:'node',format:'cjs',outfile:join(here,'community-template.cjs')});

await build({entryPoints:[join(source,'game.js')],bundle:true,format:'esm',platform:'browser',target:'chrome140',minify:true,external:['three','three/*'],outfile:join(output,'game.js'),legalComments:'inline',plugins:[{name:'local-versioned-modules',setup(b){b.onResolve({filter:/^\//},args=>args.kind==='entry-point'?null:({path:args.path,external:true}));b.onResolve({filter:/\?v=/},args=>({path:resolve(args.resolveDir,args.path.split('?')[0])}));}}]});
// Stamp every bundled document before inventory so app-only presentation is ready before paint.
async function markApp(dir){for(const entry of await readdir(dir,{withFileTypes:true})){const p=join(dir,entry.name);if(entry.isDirectory())await markApp(p);else if(entry.name.endsWith('.html'))await writeFile(p,(await readFile(p,'utf8')).replace(/<html\b/,'<html data-epik-app="desktop"'));}}
await markApp(output);
let html=(await readFile(join(root,'dist/play/test/index.html'),'utf8')).replace(/<html\b/,'<html data-epik-app="desktop"');html=html.replace(/<title>[\s\S]*?<\/title>/,'<title>Epikblox</title>');
await writeFile(join(here,'game.html'),html);await copyFile(join(here,'assets/app-icon.ico'),join(here,'icon.ico'));
const mime={'.html':'text/html; charset=utf-8','.gif':'image/gif','.xml':'application/xml','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.ico':'image/x-icon','.woff2':'font/woff2','.ttf':'font/ttf','.mp3':'audio/mpeg','.wav':'audio/wav','.ogg':'audio/ogg','.glb':'model/gltf-binary'};
const files={};async function inventory(dir,prefix=''){for(const entry of await readdir(dir,{withFileTypes:true})){const p=join(dir,entry.name),key=prefix+'/'+entry.name;if(entry.isDirectory())await inventory(p,key);else if(key!=='/manifest.json'){const data=await readFile(p);files[key]={type:mime[extname(p)]||'application/octet-stream',size:data.length,sha256:createHash('sha256').update(data).digest('hex')};}}}await inventory(output);
await writeFile(join(output,'manifest.json'),JSON.stringify({engineVersion:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),files}));
console.log(JSON.stringify({files:Object.keys(files).length,bytes:Object.values(files).reduce((n,f)=>n+f.size,0),gameBundleBytes:(await stat(join(output,'game.js'))).size}));
