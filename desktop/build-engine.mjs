import {cp,mkdir,rm,readdir,readFile,writeFile,stat,copyFile} from 'node:fs/promises';
import {resolve,join,extname,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {build} from 'esbuild';
const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,'..'),output=join(here,'engine'),source=join(here,'.engine-source');
await rm(output,{recursive:true,force:true});await rm(source,{recursive:true,force:true});await mkdir(output,{recursive:true});
await cp(join(root,'epikblox-blank/public'),source,{recursive:true});
await copyFile(join(here,'runtime/camera-body-check.js'),join(source,'desktop-camera-body-check.js'));
const patch=async(file,edits)=>{const p=join(source,file);let text=await readFile(p,'utf8');for(const [from,to]of edits){if(!text.includes(from))throw Error('Engine changed: missing '+from);text=text.replace(from,to);}await writeFile(p,text);};
await patch('game.js',[
 ["import {createClassicSettings}","import {createCameraBodyCheck} from './desktop-camera-body-check.js';\nimport {createClassicSettings}"],
 ["const renderer=new T.WebGLRenderer({antialias:!touchDevice", "const renderer=new T.WebGLRenderer({antialias:!touchDevice&&(devicePixelRatio||1)<=1"],
 ["{initial:1,max:1}","{initial:1,min:.6,max:1}"],
 ["const camera=new T.PerspectiveCamera", "const cameraBodyCheck=createCameraBodyCheck(),hiddenActors=[],shadowOrigin=new T.Vector3(),shadowUp=new T.Vector3(0,1,0);\n  const camera=new T.PerspectiveCamera"],
 ["shadowBasis.lookAt(shadowOffset,new T.Vector3(),new T.Vector3(0,1,0));","shadowBasis.lookAt(shadowOffset,shadowOrigin,shadowUp);"],
 ["const hiddenActors=[];","hiddenActors.length=0;"],
 ["Object.values(actor.parts).some(part=>new T.Box3().setFromObject(part).containsPoint(camera.position))","cameraBodyCheck(actor,camera.position)"]
]);
await patch('render-quality.js',[["Math.min(globalThis.devicePixelRatio||1,2)","Math.min(globalThis.devicePixelRatio||1,1.5)"]]);
// Local scripts share one Three runtime through the import map, instead of
// loading another copy hidden inside the game bundle.
for(const item of await readdir(join(root,'dist'),{withFileTypes:true})){
 const p=join(root,'dist',item.name);
 if(item.isDirectory()){if(['assets','textures','vendor','src','maps','materials','radio','fonts','build'].includes(item.name))await cp(p,join(output,item.name),{recursive:true});}
 else if(!/\.html$/i.test(item.name))await copyFile(p,join(output,item.name));
}
await build({entryPoints:[join(source,'game.js')],bundle:true,format:'esm',platform:'browser',target:'chrome140',minify:true,external:['three','three/*'],outfile:join(output,'game.js'),legalComments:'inline',plugins:[{name:'local-versioned-modules',setup(b){b.onResolve({filter:/^\//},args=>args.kind==='entry-point'?null:({path:args.path,external:true}));b.onResolve({filter:/\?v=/},args=>({path:resolve(args.resolveDir,args.path.split('?')[0])}));}}]});
let html=await readFile(join(root,'dist/play/test/index.html'),'utf8');html=html.replace(/<title>[\s\S]*?<\/title>/,'<title>Epikblox</title>');
await writeFile(join(here,'game.html'),html);await copyFile(join(root,'dist/Epic.ico'),join(here,'icon.ico'));
const mime={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.ico':'image/x-icon','.woff2':'font/woff2','.ttf':'font/ttf','.mp3':'audio/mpeg','.wav':'audio/wav','.ogg':'audio/ogg','.glb':'model/gltf-binary'};
const files={};async function inventory(dir,prefix=''){for(const entry of await readdir(dir,{withFileTypes:true})){const p=join(dir,entry.name),key=prefix+'/'+entry.name;if(entry.isDirectory())await inventory(p,key);else{const data=await readFile(p);files[key]={type:mime[extname(p)]||'application/octet-stream',size:data.length,sha256:createHash('sha256').update(data).digest('hex')};}}}await inventory(output);
await writeFile(join(output,'manifest.json'),JSON.stringify({engineVersion:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),files}));
console.log(JSON.stringify({files:Object.keys(files).length,bytes:Object.values(files).reduce((n,f)=>n+f.size,0),gameBundleBytes:(await stat(join(output,'game.js'))).size}));
