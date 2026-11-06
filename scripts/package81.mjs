import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);const {hash}=require('blake3-wasm');
const manifest=JSON.parse(fs.readFileSync('release80-assets-manifest.json'));
const root='dist/assets/avatar/room81';
const files=['dist/avatar-room81.js','dist/avatar-mode75.js',...fs.readdirSync(root).map(n=>root+'/'+n)];
for(const file of files){const bytes=fs.readFileSync(file);manifest['/'+file.slice(5)]={hash:hash(bytes.toString('base64')+path.extname(file).slice(1)).toString('hex').slice(0,32),size:bytes.length};}
fs.writeFileSync('release81-assets-manifest.json',JSON.stringify(manifest));
const payload=JSON.parse(fs.readFileSync('release80-payload.json'));
for(const m of payload.modules)m.content_base64=fs.readFileSync('worker81/'+m.name).toString('base64');
delete payload.assets.jwt;payload.annotations={'workers/message':'Release 81: full original golden avatar room with renderer fallback','workers/tag':'avatar-room-81'};
fs.writeFileSync('release81-payload.json',JSON.stringify(payload));
fs.writeFileSync('release81-upload.py',fs.readFileSync('release80-upload.py','utf8').replaceAll('release80','release81'));
console.log(JSON.stringify({assets:Object.keys(manifest).length,changed:files,bytes:fs.statSync('release81-payload.json').size}));
