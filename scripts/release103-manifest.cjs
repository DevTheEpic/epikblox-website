const fs=require('fs'),path=require('path'),{hash}=require('blake3-wasm');
const base=JSON.parse(fs.readFileSync('release102-assets-manifest.json')),next={...base};
const changed=JSON.parse(fs.readFileSync('release103-changed-assets.json')),removed=JSON.parse(fs.readFileSync('release103-removed-assets.json'));
for(const p of changed){const b=fs.readFileSync('dist'+p);next[p]={hash:hash(b.toString('base64')+path.extname(p).slice(1)).toString('hex').slice(0,32),size:b.length};}
for(const p of removed){if(!next[p])throw Error('Retired asset absent: '+p);delete next[p];}
for(const p in base)if(!changed.includes(p)&&!removed.includes(p)&&JSON.stringify(next[p])!==JSON.stringify(base[p]))throw Error('Unrelated asset changed: '+p);
fs.writeFileSync('release103-assets-manifest.json',JSON.stringify(next,null,2));console.log({assets:Object.keys(next).length,changed:changed.length,removed:removed.length,existingUnchanged:Object.keys(base).length-changed.length-removed.length});
