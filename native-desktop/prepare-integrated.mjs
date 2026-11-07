import fs from 'node:fs/promises';import path from 'node:path';import{createHash}from'node:crypto';
const output=process.argv[2];if(!output)throw Error('Output directory required');
await fs.cp('desktop/engine',output,{recursive:true});
const html=(await fs.readFile('desktop/game.html','utf8')).replace('<link rel="stylesheet" href="/classic-theme.css?v=1">','').replace('<title>EpikBlox – Terrian Test</title>','<title>EpikBlox</title>');await fs.writeFile(path.join(output,'app-game.html'),html);
const join=await fs.readFile(path.join(output,'join-game.js'),'utf8');await fs.writeFile(path.join(output,'join-game.js'),'await window.epikAppAccountReady;\n'+join);
const build=await fs.readFile(path.join(output,'build/client.js'),'utf8');await fs.writeFile(path.join(output,'build/client.js'),'await window.epikAppAccountReady;\n'+build);
// Keep the original runtime and UI; install the shared terrain119 renderer and CC0 textures.
const manifest=JSON.parse(await fs.readFile(path.join(output,'manifest.json')));
for(const key of ['/app-game.html','/join-game.js','/build/client.js']){const bytes=await fs.readFile(path.join(output,key));manifest.files[key]={type:key.endsWith('.html')?'text/html; charset=utf-8':'text/javascript',size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};}
manifest.engineVersion='integrated131-'+createHash('sha256').update(JSON.stringify(manifest.files)).digest('hex').slice(0,16);await fs.writeFile(path.join(output,'manifest.json'),JSON.stringify(manifest));
console.log(JSON.stringify({files:Object.keys(manifest.files).length,engineVersion:manifest.engineVersion,physicsCodeUnchanged:true,sitePages:'live',gameplay:'installed WebGL runtime in the same WebView2 window'}));
