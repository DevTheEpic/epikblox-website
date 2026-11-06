const fs=require('fs'),path=require('path'),{hash}=require('blake3-wasm');
const base=JSON.parse(fs.readFileSync('release92-assets-manifest.json')),next={...base},changed=['/assets/avatar/r15/Avatar-R15.glb','/screen-effects93.js','/gameplay-72.js','/game-ui-2017.js','/avatar-mode75.js','/avatar-mode75.css','/avatar-backdrop93.js','/assets/avatar/golden-rays93.png'],removed=[];
for(const p of changed){const b=fs.readFileSync('dist'+p);next[p]={hash:hash(b.toString('base64')+path.extname(p).slice(1)).toString('hex').slice(0,32),size:b.length};}
for(const p of removed)delete next[p];
for(const p in base)if(!removed.includes(p)&&!changed.includes(p)&&JSON.stringify(next[p])!==JSON.stringify(base[p]))throw Error('Unrelated asset changed');
fs.writeFileSync('release93-assets-manifest.json',JSON.stringify(next,null,2));fs.writeFileSync('release93-changed-assets.json',JSON.stringify(changed));console.log({assets:Object.keys(next).length,changed:changed.length});
