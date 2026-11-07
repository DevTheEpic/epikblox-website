import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {GAMES} from '../client/runtime-snapshot/game-definitions.js';
import {expandTerrainMap} from '../epikblox-blank/public/procedural-terrain.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const out=path.resolve(process.argv[2]||path.join(root,'native-rust/assets'));await fs.mkdir(path.join(out,'maps'),{recursive:true});
for(const [id,game]of Object.entries(GAMES)){const file=path.join(root,'multiplayer-server',id==='crossroads'?'map.json':`maps/${id}.json`);const raw=JSON.parse(await fs.readFile(file));const map=expandTerrainMap({...raw,gameId:id});await fs.writeFile(path.join(out,'maps',`${id}.json`),JSON.stringify(map,(_,v)=>ArrayBuffer.isView(v)?Array.from(v):v));}
await fs.copyFile(path.join(root,'native-desktop/assets/source/private-lab.json'),path.join(out,'maps/private-lab.json'));
await fs.writeFile(path.join(out,'games.json'),JSON.stringify(GAMES));
await fs.mkdir(path.join(out,'places'),{recursive:true});
for(const id of Object.keys(GAMES))await fs.copyFile(path.join(root,'epikblox-blank/public/assets/places',id+'.png'),path.join(out,'places',id+'.png'));
await fs.copyFile(path.join(root,'epikblox-blank/public/assets/branding/epikblox-monochrome-2015-o.png'),path.join(out,'logo.png'));

for(const file of ['app-icon.png','icon.ico','day-sky.png','night-sky.png','surfaces.png','grass.png','rock.png','sand.png'])await fs.copyFile(path.join(root,'native-desktop/assets/source',file),path.join(out,file));
await fs.copyFile(path.join(root,'native-desktop/assets/source/fonts/Regular.ttf'),path.join(out,'font.ttf'));
await fs.copyFile(path.join(root,'native-desktop/assets/source/fonts/OFL.txt'),path.join(out,'FONT-LICENSE.txt'));
for(const script of ['prepare-avatar.py','prepare-tools.py']){const result=spawnSync(process.env.PYTHON||'python3',[path.join(root,'native-desktop',script),out],{stdio:'inherit'});if(result.status!==0)process.exit(result.status||1);}
const {TOOL_GRIPS}=await import('../multiplayer-server/weapon-grips.js');await fs.writeFile(path.join(out,'grips.json'),JSON.stringify(TOOL_GRIPS));
console.log(`Prepared native assets in ${out}`);
