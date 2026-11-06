const fs=require('fs'),path=require('path'),{hash}=require('blake3-wasm');
const base=JSON.parse(fs.readFileSync('release97-assets-manifest.json')),next={...base};
const changed=['/screen-effects93.js','/textures/epik/sun98-mask.svg','/textures/epik/sun98-flare.svg'];
for(const p of changed){fs.mkdirSync(path.dirname('dist'+p),{recursive:true});fs.copyFileSync('epikblox-blank/public'+p,'dist'+p);const b=fs.readFileSync('dist'+p);next[p]={hash:hash(b.toString('base64')+path.extname(p).slice(1)).toString('hex').slice(0,32),size:b.length};}
for(const p in base)if(!changed.includes(p)&&JSON.stringify(next[p])!==JSON.stringify(base[p]))throw Error('Unrelated asset changed: '+p);
if(Object.keys(next).some(p=>p.includes('audio98')||p.includes('/audio/epik98/')))throw Error('Sound revamp included');
fs.writeFileSync('release99-assets-manifest.json',JSON.stringify(next,null,2));fs.writeFileSync('release99-changed-assets.json',JSON.stringify(changed));console.log({assets:Object.keys(next).length,added:2,updated:1,unchanged:Object.keys(base).length-1,audioAssetsUnchanged:true});
