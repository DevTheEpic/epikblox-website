const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const asar=require('../../desktop/node_modules/@electron/asar');
const root=path.resolve(__dirname,'../..'),archive=process.argv[2]||path.join(root,'desktop/release-ship113/win-unpacked/resources/app.asar');
const source=JSON.parse(fs.readFileSync(path.join(root,'desktop/engine/manifest.json'))),installed=JSON.parse(asar.extractFile(archive,'engine/manifest.json'));
assert.deepEqual(installed,source);assert(installed.engineVersion.startsWith('client113-'));
assert.equal(JSON.parse(asar.extractFile(archive,'package.json')).version,'1.290.11418');
for(const name of ['main.cjs','routing.cjs','network.cjs','redirect-fetch.cjs','preload.cjs','game.html'])assert.deepEqual(asar.extractFile(archive,name),fs.readFileSync(path.join(root,'desktop',name)),name);
for(const [key,entry] of Object.entries(source.files)){const b=asar.extractFile(archive,'engine'+key);assert.equal(b.length,entry.size,key);assert.equal(createHash('sha256').update(b).digest('hex'),entry.sha256,key);}
assert(asar.extractFile(archive,'engine/app-updates.js').toString().includes("id='app-update-check'"));
console.log('Verified installed version, network fix, Settings updates and all '+Object.keys(source.files).length+' packaged engine files against their checksums.');
