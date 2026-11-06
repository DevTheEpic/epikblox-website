import fs from 'node:fs/promises';import assert from 'node:assert/strict';import{createHash}from'node:crypto';
const root='native-desktop/build/preview/engine',manifest=JSON.parse(await fs.readFile(root+'/manifest.json'));let total=0;
for(const[key,value]of Object.entries(manifest.files)){const bytes=await fs.readFile(root+key);assert.equal(bytes.length,value.size,key);assert.equal(createHash('sha256').update(bytes).digest('hex'),value.sha256,key);total++;}
const build=await fs.readFile(root+'/build/client.js','utf8');assert(build.startsWith('await window.epikAppAccountReady;\n'));assert.equal(build.slice(build.indexOf('\n')+1),await fs.readFile('desktop/engine/build/client.js','utf8'));
assert((await fs.readFile(root+'/game.js')).equals(await fs.readFile('desktop/engine/game.js')));
assert(!(await fs.readFile(root+'/app-game.html','utf8')).includes('classic-theme.css'));
console.log(JSON.stringify({files:total,manifestHashesMatch:true,installedGameplayMatchesBuild:true,installedEditorMatchesBuild:true}));
