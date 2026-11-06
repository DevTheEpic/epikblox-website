// Page-only release; retain every existing app update and download asset.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
const {hash}=createRequire(import.meta.url)('blake3-wasm');
const manifest=JSON.parse(await fs.readFile('release122-assets-manifest.json'));
const changed=['/new/bobux/index.html','/bobux/index.html','/new/bobux-packages123.css','/new/terms/index.html','/terms/index.html'];
for(const key of changed){
 const bytes=await fs.readFile('dist'+key);
 const out='stage123/assets'+key;
 await fs.mkdir(path.dirname(out),{recursive:true});
 await fs.writeFile(out,bytes);
 manifest[key]={hash:hash(bytes.toString('base64')+path.extname(key).slice(1)).toString('hex').slice(0,32),size:bytes.length};
}
await fs.writeFile('release123-assets-manifest.json',JSON.stringify(manifest,null,2)+'\n');
await fs.writeFile('release123-changed-assets.json',JSON.stringify(changed,null,2)+'\n');
console.log(JSON.stringify({assets:Object.keys(manifest).length,changed}));
