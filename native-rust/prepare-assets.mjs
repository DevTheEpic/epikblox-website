import {prepareHazardMesh} from './prepare-hazard-mesh.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {GAMES} from '../client/runtime-snapshot/game-definitions.js';
import {expandTerrainMap} from '../epikblox-blank/public/procedural-terrain.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const out=path.resolve(process.argv[2]||path.join(root,'native-rust/assets'));await fs.mkdir(path.join(out,'maps'),{recursive:true});
await fs.cp(path.join(root,'native-rust/studio-icons'),path.join(out,'studio'),{recursive:true,filter:file=>!file.endsWith('.ico')});
await prepareHazardMesh(out);
for (const file of ['forcefield_glow_main.png','forcefield_vortex_main.png']) {
    await fs.copyFile(path.join(root, 'epikblox-blank/public/assets/forcefield80', file), path.join(out, file));
}
for(const [id,game]of Object.entries(GAMES)){const file=path.join(root,'multiplayer-server',id==='crossroads'?'map.json':`maps/${id}.json`);const raw=JSON.parse(await fs.readFile(file));const map=expandTerrainMap({...raw,gameId:id});await fs.writeFile(path.join(out,'maps',`${id}.json`),JSON.stringify(map,(_,v)=>ArrayBuffer.isView(v)?Array.from(v):v));}
await fs.copyFile(path.join(root,'native-desktop/assets/source/private-lab.json'),path.join(out,'maps/private-lab.json'));
await fs.writeFile(path.join(out,'games.json'),JSON.stringify(GAMES));
await fs.mkdir(path.join(out,'places'),{recursive:true});
for(const id of Object.keys(GAMES))await fs.copyFile(path.join(root,'epikblox-blank/public/assets/places',id+'.png'),path.join(out,'places',id+'.png'));
await fs.copyFile(path.join(root,'epikblox-blank/public/assets/branding/epikblox-monochrome-2015-o.png'),path.join(out,'logo.png'));
const {Resvg}=await import('./asset-tools/node_modules/@resvg/resvg-js/index.js');
for(const [name,file]of [['navigation','new/images/Shared/navigation_02012016.svg'],['currency','new/images/epik-currency.svg']]){
 const svg=await fs.readFile(path.join(root,'epikblox-blank/public',file));
 await fs.writeFile(path.join(out,name+'.png'),new Resvg(svg,{fitTo:{mode:'zoom',value:3}}).render().asPng());
}

for(const file of ['app-icon.png','icon.ico','day-sky.png','night-sky.png','surfaces.png','grass.png','rock.png','sand.png'])await fs.copyFile(path.join(root,'native-desktop/assets/source',file),path.join(out,file));
await fs.copyFile(path.join(root,'native-desktop/assets/source/fonts/Regular.ttf'),path.join(out,'font.ttf'));
await fs.mkdir(path.join(out,'audio'),{recursive:true});
for(const file of ['jump.wav','fall.wav','walk.mp3'])await fs.copyFile(path.join(root,'client/runtime-snapshot/src',file),path.join(out,'audio',file));
for(const file of await fs.readdir(path.join(root,'client/runtime-snapshot/assets/2008')))if(file.endsWith('.wav'))await fs.copyFile(path.join(root,'client/runtime-snapshot/assets/2008',file),path.join(out,'audio',file));
for(const file of ['drink.ogg','open.ogg'])await fs.copyFile(path.join(root,'client/runtime-snapshot/assets/epikcola',file),path.join(out,'audio',file));
await fs.copyFile(path.join(root,'native-desktop/assets/source/fonts/OFL.txt'),path.join(out,'FONT-LICENSE.txt'));
await fs.mkdir(path.join(out,'accessories'),{recursive:true});
for(const file of await fs.readdir(path.join(root,'client/runtime-snapshot/assets/accessories')))if(file.endsWith('.glb'))await fs.copyFile(path.join(root,'client/runtime-snapshot/assets/accessories',file),path.join(out,'accessories',file));
const {configureAvatarWebP,decodeAvatarPixels}=await import('../src/avatar-pixels.js');
const {encodePNG}=await import('../src/clothing-png.js');
// Reuse the browser's original sky masks and archived 25-frame normal atlas.
const {default: jpeg} = await import('jpeg-js');
const skyTexture = async name => jpeg.decode(await fs.readFile(
  path.join(root,'client/runtime-snapshot/textures/2008',name+'.jpg')), {useTArray:true});
const sun = await skyTexture('sun');
await fs.writeFile(path.join(out,'sun-mask.png'),await encodePNG({width:sun.width,height:sun.height,pixels:sun.data}));
const moon = await skyTexture('moon');
const moonAlpha = await skyTexture('moon-alpha');
if(moon.width!==moonAlpha.width || moon.height!==moonAlpha.height)throw Error('Moon alpha dimensions differ');
for(let i=0;i<moon.data.length;i+=4)moon.data[i+3]=moonAlpha.data[i+1];
await fs.writeFile(path.join(out,'moon-disc.png'),await encodePNG({width:moon.width,height:moon.height,pixels:moon.data}));
await fs.copyFile(path.join(root,'client/runtime-snapshot/textures/2013/water-normal-atlas.png'),
  path.join(out,'water-normal-atlas.png'));
const {createRequire}=await import('node:module');
configureAvatarWebP(await WebAssembly.compile(await fs.readFile(createRequire(import.meta.url).resolve('@jsquash/webp/codec/dec/webp_dec.wasm'))));
for(const [name,source]of [['face','Face'],['frown','Frown']]){const image=await decodeAvatarPixels(await fs.readFile(path.join(root,'client/runtime-snapshot/src',source+'.webp')));await fs.writeFile(path.join(out,name+'.png'),await encodePNG(image));}
await fs.copyFile(path.join(root,'client/runtime-snapshot/src/Logo.png'),path.join(out,'avatar-logo.png'));
for(const file of ['shirt-template.png','classic-shirt-template.png'])await fs.copyFile(path.join(root,'client/runtime-snapshot/assets/clothing',file),path.join(out,file));
for(const script of ['prepare-avatar.py']){const result=spawnSync(process.env.PYTHON||'python3',[path.join(root,'native-desktop',script),out],{stdio:'inherit'});if(result.status!==0)process.exit(result.status||1);}
const pages=spawnSync(process.env.PYTHON||'python3',[path.join(root,'native-rust/prepare-pages.py'),out],{stdio:'inherit'});if(pages.status!==0)process.exit(pages.status||1);
const avatarGameplay=spawnSync(process.env.PYTHON||'python3',[path.join(root,'native-rust/prepare-avatar-gameplay.py'),path.join(root,'client/runtime-snapshot'),out],{stdio:'inherit'});
if(avatarGameplay.status!==0)process.exit(avatarGameplay.status||1);
const {TOOL_GRIPS}=await import('../multiplayer-server/weapon-grips.js');await fs.writeFile(path.join(out,'grips.json'),JSON.stringify(TOOL_GRIPS));
const {createHash}=await import('node:crypto');const files=[];
async function list(folder){for(const entry of await fs.readdir(folder,{withFileTypes:true})){const file=path.join(folder,entry.name);if(entry.isDirectory())await list(file);else if(entry.name!=='manifest.json'){const bytes=await fs.readFile(file);files.push({path:path.relative(out,file).split(path.sep).join('/'),size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});}}}
await list(out);files.sort((a,b)=>a.path.localeCompare(b.path));await fs.writeFile(path.join(out,'manifest.json'),JSON.stringify({version:'0.4.4',files}));
console.log(`Prepared native assets in ${out}`);
