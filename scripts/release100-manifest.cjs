const fs=require('fs'),path=require('path'),{hash}=require('blake3-wasm');
const base=JSON.parse(fs.readFileSync('release99-assets-manifest.json')),next={...base},changed=['/right-drag100.js'];
for(const p of changed){fs.mkdirSync(path.dirname('dist'+p),{recursive:true});fs.copyFileSync('epikblox-blank/public'+p,'dist'+p);const b=fs.readFileSync('dist'+p);next[p]={hash:hash(b.toString('base64')+path.extname(p).slice(1)).toString('hex').slice(0,32),size:b.length};}
for(const p in base)if(JSON.stringify(next[p])!==JSON.stringify(base[p]))throw Error('Existing asset changed: '+p);
fs.writeFileSync('release100-assets-manifest.json',JSON.stringify(next,null,2));fs.writeFileSync('release100-changed-assets.json',JSON.stringify(changed));console.log({assets:Object.keys(next).length,added:1,existingUnchanged:Object.keys(base).length});
