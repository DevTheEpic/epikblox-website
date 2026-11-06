import fs from 'node:fs/promises';import path from 'node:path';import{createHash}from'node:crypto';import{createRequire}from'node:module';
import{validateWindowsUpdateFeed}from'./windows-update-feed.mjs';
const require=createRequire(import.meta.url),{hash}=require('blake3-wasm'),out='stage115/assets';
const base=JSON.parse(await fs.readFile('release114-assets-manifest.json'));if(Object.keys(base).length!==1182)throw Error('Unexpected baseline');
const manifest={...base},changed=[];
async function asset(key,data){if(typeof data==='string')data=Buffer.from(data);await fs.mkdir(path.dirname(out+key),{recursive:true});await fs.writeFile(out+key,data);manifest[key]={hash:hash(data.toString('base64')+path.extname(key).slice(1)).toString('hex').slice(0,32),size:data.length};changed.push(key);}
for(const [key,file]of [['/search115.js','web115/search.js'],['/search115.css','web115/search.css'],['/new/navbar.html','client/runtime-snapshot/new/navbar.html'],['/navbar.html','client/runtime-snapshot/new/navbar.html']])await asset(key,await fs.readFile(file));
const installer=await fs.readFile('native-client/build/Epikblox-0.2.1-Setup.exe');const sha256=createHash('sha256').update(installer).digest('hex'),sha512=createHash('sha512').update(installer).digest('base64');
const parts=[];for(let i=0;i<installer.length;i+=24*1024*1024){const bytes=installer.subarray(i,i+24*1024*1024),key='/download/releases/'+sha256+'/part-'+String(parts.length).padStart(3,'0')+'.bin';await asset(key,bytes);parts.push({path:key,size:bytes.length});}
const windows={version:'1.290.11420',nativeVersion:'0.2.1',runtime:'native',size:installer.length,sha256,sha512,parts};
const feed=`version: 1.290.11420\nfiles:\n  - url: Epikblox.exe\n    sha512: ${sha512}\n    size: ${installer.length}\npath: Epikblox.exe\nsha512: ${sha512}\nreleaseDate: '2026-10-31T16:00:00.000Z'\n`;
validateWindowsUpdateFeed(feed,{size:installer.length,sha512});
await asset('/download/windows.json',JSON.stringify(windows));await asset('/download/releases/'+sha256+'/windows.json',JSON.stringify(windows));await asset('/download/latest.yml',feed);
const native={channel:'native-preview',version:'0.2.1',engine:'Godot 4.7.2',components:[]};
for(const name of ['engine.zip','client.pck']){const data=await fs.readFile('native-client/build/'+name),digest=createHash('sha256').update(data).digest('hex'),component={name,size:data.length,sha256:digest,parts:[]};
 for(let i=0;i<data.length;i+=8*1024*1024){const bytes=data.subarray(i,i+8*1024*1024),key='/native-preview/files/'+digest+'-'+String(component.parts.length).padStart(3,'0')+'.bin';await asset(key,bytes);component.parts.push({path:key,size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});}
 if(name==='engine.zip')component.unpacked_sha256=createHash('sha256').update(await fs.readFile('native-client/build/EpikbloxEngine.exe')).digest('hex');native.components.push(component);
}
await asset('/native-preview/latest.json',JSON.stringify(native));await asset('/native/latest.json',JSON.stringify(native));
await fs.writeFile('stage115/installer.json',JSON.stringify(windows,null,2));await fs.writeFile('stage115/native-release.json',JSON.stringify(native,null,2));await fs.writeFile('release115-assets-manifest.json',JSON.stringify(manifest));await fs.writeFile('release115-changed-assets.json',JSON.stringify(changed,null,2));
console.log(JSON.stringify({assets:Object.keys(manifest).length,changed:changed.length,installer:windows,pack:native.components[1]},null,2));
