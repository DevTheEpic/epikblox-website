const fs=require('fs'),path=require('path'),{hash}=require('blake3-wasm');
const base=JSON.parse(fs.readFileSync('release88-assets-manifest.json')),next={...base},changed=['/src/Avatar-2008.glb','/assets/avatar/r15/Avatar-R15.glb','/assets/bodies89/base2.glb','/avatar-package.js','/avatar-surfaces.js','/surface-atlas.js','/img/Surfaces-B89.png','/thumbnail-textures/surfaces.png'],removed=[];
for(const p of changed){const b=fs.readFileSync('dist'+p);next[p]={hash:hash(b.toString('base64')+path.extname(p).slice(1)).toString('hex').slice(0,32),size:b.length};}
for(const p of removed)delete next[p];
for(const p in base)if(!removed.includes(p)&&!changed.includes(p)&&JSON.stringify(next[p])!==JSON.stringify(base[p]))throw Error('Unrelated asset changed');
fs.writeFileSync('release89-assets-manifest.json',JSON.stringify(next,null,2));fs.writeFileSync('release89-changed-assets.json',JSON.stringify(changed));console.log({assets:Object.keys(next).length,changed:changed.length});
