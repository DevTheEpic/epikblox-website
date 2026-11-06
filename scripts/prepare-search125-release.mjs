import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const {hash}=createRequire(import.meta.url)('blake3-wasm');
const manifest=JSON.parse(await fs.readFile('release124-assets-manifest.json'));
const snapshot=JSON.parse(await fs.readFile('client/runtime-snapshot/manifest.json'));
const changed=['/new/search125.js','/new/search125.css','/new/search/index.html'];
for(const key of changed){
 const bytes=await fs.readFile('epikblox-blank/public'+key);
 for(const base of ['stage125/assets','dist','client/runtime-snapshot']){
  await fs.mkdir(path.dirname(base+key),{recursive:true});await fs.writeFile(base+key,bytes);
 }
 manifest[key]={hash:hash(bytes.toString('base64')+path.extname(key).slice(1)).toString('hex').slice(0,32),size:bytes.length};
 snapshot.files[key]={size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),type:key.endsWith('.js')?'text/javascript':key.endsWith('.css')?'text/css':'text/html; charset=utf-8'};
}
await fs.writeFile('client/runtime-snapshot/manifest.json',JSON.stringify(snapshot,null,2)+'\n');
await fs.writeFile('release125-assets-manifest.json',JSON.stringify(manifest,null,2)+'\n');
await fs.writeFile('release125-changed-assets.json',JSON.stringify(changed,null,2)+'\n');
console.log(JSON.stringify({assets:Object.keys(manifest).length,changed}));
