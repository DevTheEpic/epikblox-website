// Prepare immutable downloads and migration feeds. No deployment occurs here.
import fs from 'node:fs/promises';import path from 'node:path';import{createHash}from'node:crypto';import{createRequire}from'node:module';
import{validateWindowsUpdateFeed}from'./windows-update-feed.mjs';import{validate}from'../native-desktop/updater/download.mjs';
const require=createRequire(import.meta.url),{hash}=require('blake3-wasm'),sha=b=>createHash('sha256').update(b).digest('hex');
const base=JSON.parse(await fs.readFile('release117-assets-manifest.json')),manifest={...base},changed=[];
async function asset(key,bytes){if(typeof bytes==='string')bytes=Buffer.from(bytes);await fs.mkdir(path.dirname('stage118/assets'+key),{recursive:true});await fs.writeFile('stage118/assets'+key,bytes);manifest[key]={hash:hash(bytes.toString('base64')+path.extname(key).slice(1)).toString('hex').slice(0,32),size:bytes.length};changed.push(key);}
const installer=await fs.readFile('native-desktop/build/EpikBlox-0.3.1-Setup.exe'),digest=sha(installer),sha512=createHash('sha512').update(installer).digest('base64'),parts=[];
for(let at=0;at<installer.length;at+=24*1024*1024){const bytes=installer.subarray(at,at+24*1024*1024),key='/download/releases/'+digest+'/part-'+String(parts.length).padStart(3,'0')+'.bin';await asset(key,bytes);parts.push({path:key,size:bytes.length});}
const release={version:'1.290.11424',nativeVersion:'0.3.1',runtime:'webview2-webgl',sameWindowGameplay:true,size:installer.length,sha256:digest,sha512,parts};
await asset('/download/releases/'+digest+'/windows.json',JSON.stringify(release));await asset('/download/windows.json',JSON.stringify(release));
const feed=`version: 1.290.11424\nfiles:\n  - url: Epikblox.exe\n    sha512: ${sha512}\n    size: ${installer.length}\npath: Epikblox.exe\nsha512: ${sha512}\nreleaseDate: '${new Date().toISOString()}'\n`;
validateWindowsUpdateFeed(feed,{size:installer.length,sha512});await asset('/download/latest.yml',feed);
const native={channel:'native-cpp',version:'0.3.1',size:installer.length,sha256:digest,parts:[]};
for(let at=0;at<installer.length;at+=8*1024*1024){const bytes=installer.subarray(at,at+8*1024*1024),key=`/native-desktop/files/${digest}/${String(native.parts.length).padStart(3,'0')}.bin`;await asset(key,bytes);native.parts.push({path:key,size:bytes.length,sha256:sha(bytes)});}validate(native);await asset('/native-desktop/latest.json',JSON.stringify(native));
// Legacy clients require these two historical component names. engine.zip contains
// only the NSIS migration bridge; client.pck is a text marker, never a game pack.
const legacy={channel:'native-preview',version:'0.3.1',engine:'EpikBlox single-window migration',components:[]};
for(const name of ['engine.zip','client.pck']){const data=await fs.readFile('native-desktop/build/migration/'+name),digest=sha(data),component={name,size:data.length,sha256:digest,parts:[]};for(let at=0;at<data.length;at+=8*1024*1024){const bytes=data.subarray(at,at+8*1024*1024),key='/native-preview/files/'+digest+'-'+String(component.parts.length).padStart(3,'0')+'.bin';await asset(key,bytes);component.parts.push({path:key,size:bytes.length,sha256:sha(bytes)});}if(name==='engine.zip')component.unpacked_sha256=sha(await fs.readFile('native-desktop/build/EpikBloxMigration.exe'));legacy.components.push(component);}
await asset('/native-preview/latest.json',JSON.stringify(legacy));await asset('/native/latest.json',JSON.stringify(legacy));
await fs.writeFile('stage118/installer.json',JSON.stringify(release,null,2));await fs.writeFile('release118-assets-manifest.json',JSON.stringify(manifest));await fs.writeFile('release118-changed-assets.json',JSON.stringify(changed,null,2));
await fs.writeFile('stage118/rollout.json',JSON.stringify({published:false,cutoffEnabled:true,installerSha256:digest,downloadURL:'/download/Epikblox-'+digest+'.exe',baseAssets:Object.keys(base).length,changed,knownLimitations:['Windows execution and two real-client validation not performed','Windows WebView2 input/audio and authenticated multiplayer still need hands-on confirmation; Linux offline rendering is an approximation']},null,2));
console.log(JSON.stringify({installerSha256:digest,installerBytes:installer.length,baseAssets:Object.keys(base).length,changedAssets:changed.length,assets:Object.keys(manifest).length}));
