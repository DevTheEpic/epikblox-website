// Direct source preparation. No checkout, repository, Actions, or GitHub API.
import fs from 'node:fs/promises';import path from 'node:path';import {fileURLToPath}from'node:url';
const root=path.dirname(fileURLToPath(import.meta.url)),maps=['doomspire','fencing','midnight-sword-fight','moon-falling','speeding-wall','teapots-of-doom','terrian-test'];
await fs.mkdir(path.join(root,'map-assets/maps'),{recursive:true});
for(const p of ['map.json',...maps.map(x=>'maps/'+x+'.json')]){const bytes=await fs.readFile(path.join(root,'../multiplayer-server',p));const map=JSON.parse(bytes);if(!map.parts&&!map.terrain)throw Error('Invalid map '+p);await fs.writeFile(path.join(root,'map-assets',p),bytes);}
console.log('Prepared backend map assets. Run the isolated fixture before any deployment.');
