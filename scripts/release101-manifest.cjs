const fs=require('fs'),path=require('path'),{hash}=require('blake3-wasm');
const base=JSON.parse(fs.readFileSync('release100-assets-manifest.json')),next={...base};
const changed=['/surface-atlas.js','/img/Surfaces-E101.png','/thumbnail-textures/surfaces.png','/src/Plain Sky.png','/thumbnail-textures/day.png'];
for(const p of changed){fs.mkdirSync(path.dirname('dist'+p),{recursive:true});fs.copyFileSync('epikblox-blank/public'+p,'dist'+p);const b=fs.readFileSync('dist'+p);next[p]={hash:hash(b.toString('base64')+path.extname(p).slice(1)).toString('hex').slice(0,32),size:b.length};}
for(const p in base)if(!changed.includes(p)&&JSON.stringify(next[p])!==JSON.stringify(base[p]))throw Error('Unrelated asset changed: '+p);
fs.writeFileSync('release101-assets-manifest.json',JSON.stringify(next,null,2));fs.writeFileSync('release101-changed-assets.json',JSON.stringify(changed));console.log({assets:Object.keys(next).length,changed:changed.length,existingUnchanged:Object.keys(base).length-4});
