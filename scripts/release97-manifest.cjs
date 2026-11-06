const fs=require('fs'),path=require('path'),{hash}=require('blake3-wasm');
const base=JSON.parse(fs.readFileSync('release96-assets-manifest.json')),next={...base};
const changed=['/gameplay-feel97.js','/gameplay-lab97.js','/gameplay-lab97.css'];
for(const p of changed){fs.copyFileSync('epikblox-blank/public'+p,'dist'+p);const b=fs.readFileSync('dist'+p);next[p]={hash:hash(b.toString('base64')+path.extname(p).slice(1)).toString('hex').slice(0,32),size:b.length};}
for(const p in base)if(JSON.stringify(next[p])!==JSON.stringify(base[p]))throw Error('Existing asset changed: '+p);
fs.writeFileSync('release97-assets-manifest.json',JSON.stringify(next,null,2));fs.writeFileSync('release97-changed-assets.json',JSON.stringify(changed));console.log({assets:Object.keys(next).length,added:changed.length,existingUnchanged:Object.keys(base).length});
