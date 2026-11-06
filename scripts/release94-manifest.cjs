const fs=require('fs'),path=require('path'),{hash}=require('blake3-wasm');
const base=JSON.parse(fs.readFileSync('release93-assets-manifest.json')),next={...base},changed=['/screen-effects93.js','/hell-maze94.js','/hell-maze94-core.js','/hell-audio94.js','/assets/horror94/hollow-wind.mp3'],removed=[];
for(const p of changed){const b=fs.readFileSync('dist'+p);next[p]={hash:hash(b.toString('base64')+path.extname(p).slice(1)).toString('hex').slice(0,32),size:b.length};}
for(const p of removed)delete next[p];
for(const p in base)if(!removed.includes(p)&&!changed.includes(p)&&JSON.stringify(next[p])!==JSON.stringify(base[p]))throw Error('Unrelated asset changed');
fs.writeFileSync('release94-assets-manifest.json',JSON.stringify(next,null,2));fs.writeFileSync('release94-changed-assets.json',JSON.stringify(changed));console.log({assets:Object.keys(next).length,changed:changed.length});
